-- Layaway handover prices at the amount agreed at the deposit, at the root.
--
-- 0108 corrected the sale after create_sale had already priced it from today's catalogue. That
-- worked for the numbers but not for the shop: the customer's credit check runs on the sale as
-- created, so a price rise between deposit and handover produced an unpaid balance the customer
-- never owed and the handover was refused outright ("تجاوز البيع الآجل حد ائتمان العميل").
--
-- The price therefore has to be right before create_sale runs. create_sale now honours a unit
-- price supplied in its items, but only while the transaction-local switch below is on, which only
-- complete_layaway sets. Catalogue pricing stays the rule for every other sale, which is the
-- behaviour the till and the tests already pin.

drop function if exists public.apply_layaway_prices(uuid, uuid);

CREATE OR REPLACE FUNCTION public.create_sale(p_idempotency_key uuid, p_items jsonb, p_payments jsonb, p_discount_percent numeric DEFAULT 0, p_customer_phone text DEFAULT NULL::text, p_invoice_number bigint DEFAULT NULL::bigint, p_device_code text DEFAULT NULL::text, p_coupon_code text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid := auth.uid();
  v_role text;
  v_limit numeric;
  v_subtotal numeric := 0;
  v_discount numeric := 0;
  v_total numeric := 0;
  v_paid numeric := 0;
  v_sale_id uuid;
  v_invoice bigint;
  v_existing_total numeric;
  item jsonb;
  aggregate_item record;
  v_variant uuid;
  v_sale_item_id uuid;
  v_qty integer;
  v_price numeric;
  v_cost numeric;
  v_name text;
  v_barcode text;
  v_stock integer;
  v_line numeric;
  v_customer uuid;
  v_coupon jsonb;
  v_coupon_code text;
  v_coupon_discount numeric := 0;
  v_created boolean := false;
begin
  if v_user is null then
    raise exception 'يجب تسجيل الدخول';
  end if;

  select role::text, max_discount_percent
    into v_role, v_limit
  from public.profiles
  where id = v_user and is_active = true;

  if v_role is null then
    raise exception 'الحساب غير مفعل';
  end if;

  -- Selling is for an admin or a seller. The device writes straight to this function, so the
  -- check has to live here rather than only in the API route the device no longer calls.
  if v_role not in ('admin', 'seller') then
    raise exception 'هذا الحساب لا يملك صلاحية البيع';
  end if;

  if p_discount_percent is null or p_discount_percent < 0 or p_discount_percent > 100 then
    raise exception 'نسبة الخصم يجب أن تكون بين 0 و100';
  end if;

  if v_role <> 'admin' and p_discount_percent > coalesce(v_limit, 0) then
    raise exception 'الخصم يتجاوز الحد الذي حدده Admin';
  end if;

  if jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'أضف صنفًا واحدًا على الأقل';
  end if;

  if jsonb_typeof(p_payments) is distinct from 'array' then
    raise exception 'بيانات الدفع غير صحيحة';
  end if;

  -- A completed request may be retried after a timeout. Return its invoice before
  -- touching stock so an idempotent retry still succeeds when stock is now zero.
  select id, invoice_number, total
    into v_sale_id, v_invoice, v_existing_total
  from public.sales
  where idempotency_key = p_idempotency_key;

  if v_sale_id is not null then
    return jsonb_build_object(
      'id', v_sale_id,
      'invoice_number', v_invoice,
      'total', v_existing_total,
      'duplicate', true
    );
  end if;

  -- Lock each variant once in deterministic order and validate the aggregated
  -- requested quantity. This prevents duplicate lines from bypassing stock checks.
  for aggregate_item in
    select
      (entry.value->>'variant_id')::uuid as variant_id,
      sum((entry.value->>'quantity')::integer)::integer as requested_quantity
    from jsonb_array_elements(p_items) as entry(value)
    group by (entry.value->>'variant_id')::uuid
    order by (entry.value->>'variant_id')::uuid
  loop
    if aggregate_item.requested_quantity <= 0 then
      raise exception 'كمية غير صحيحة';
    end if;

    select quantity - coalesce(reserved_quantity, 0) into v_stock
    from public.inventory
    where variant_id = aggregate_item.variant_id
    for update;

    if not found then
      raise exception 'متغير المنتج غير موجود في سجل المخزون';
    end if;
  end loop;

  -- A retry may have waited behind the first request on the inventory locks.
  -- Check the idempotency key again before validating the newly reduced stock.
  select id, invoice_number, total
    into v_sale_id, v_invoice, v_existing_total
  from public.sales
  where idempotency_key = p_idempotency_key;

  if v_sale_id is not null then
    return jsonb_build_object(
      'id', v_sale_id,
      'invoice_number', v_invoice,
      'total', v_existing_total,
      'duplicate', true
    );
  end if;

  for aggregate_item in
    select
      (entry.value->>'variant_id')::uuid as variant_id,
      sum((entry.value->>'quantity')::integer)::integer as requested_quantity
    from jsonb_array_elements(p_items) as entry(value)
    group by (entry.value->>'variant_id')::uuid
    order by (entry.value->>'variant_id')::uuid
  loop
    select quantity - coalesce(reserved_quantity, 0) into v_stock
    from public.inventory
    where variant_id = aggregate_item.variant_id;

    if not found or coalesce(v_stock, 0) < aggregate_item.requested_quantity then
      raise exception 'الكمية غير كافية للمخزون';
    end if;
  end loop;

  -- Re-read trusted product prices from the database; never trust client prices.
  for item in select value from jsonb_array_elements(p_items)
  loop
    v_variant := (item->>'variant_id')::uuid;
    v_qty := (item->>'quantity')::integer;

    if v_qty <= 0 then
      raise exception 'كمية غير صحيحة';
    end if;

    select p.sale_price, p.name, v.barcode
      into v_price, v_name, v_barcode
    from public.product_variants v
    join public.products p on p.id = v.product_id
    where v.id = v_variant and p.is_active = true;

    if not found then
      raise exception 'الصنف غير موجود أو غير نشط';
    end if;

    -- A layaway handover prices at the amount agreed when the deposit was taken. complete_layaway
    -- switches this on for its own transaction only; every other sale keeps catalogue prices.
    if current_setting('bartika.agreed_prices', true) = 'on' and (item->>'unit_price') is not null then
      v_price := (item->>'unit_price')::numeric;
    end if;

    v_subtotal := v_subtotal + round(v_price * v_qty, 2);
  end loop;

  v_discount := round(v_subtotal * p_discount_percent / 100, 2);

  -- A coupon comes off what is left after the percentage discount, and the database decides both
  -- the code and the amount: the till sends the code, never the discount.
  if nullif(trim(coalesce(p_coupon_code, '')), '') is not null then
    v_coupon := public.validate_coupon(p_coupon_code, v_subtotal - v_discount);
    if not coalesce((v_coupon->>'ok')::boolean, false) then
      raise exception '%', coalesce(v_coupon->>'error', 'الكود غير صالح.');
    end if;
    v_coupon_code := v_coupon->>'code';
    v_coupon_discount := coalesce((v_coupon->>'discount')::numeric, 0);
  end if;

  v_total := v_subtotal - v_discount - v_coupon_discount;

  if exists (
    select 1
    from jsonb_array_elements(p_payments) as entry(value)
    where coalesce((entry.value->>'amount')::numeric, 0) <= 0
       or coalesce(entry.value->>'method', '') not in ('cash', 'instapay', 'visa')
  ) then
    raise exception 'راجع وسيلة الدفع والمبلغ؛ يجب أن تكون كل دفعة موجبة وصحيحة';
  end if;

  select coalesce(sum((entry.value->>'amount')::numeric), 0)
    into v_paid
  from jsonb_array_elements(p_payments) as entry(value);

  if v_total = 0 then
    if v_paid <> 0 then
      raise exception 'لا يمكن تحصيل مبلغ على فاتورة إجماليها صفر';
    end if;
  elsif v_paid <= 0 or v_paid > v_total then
    raise exception 'قيمة الدفع غير صحيحة';
  end if;

  if v_paid < v_total and nullif(trim(coalesce(p_customer_phone, '')), '') is null then
    raise exception 'يلزم رقم العميل عند وجود مبلغ متبقٍ';
  end if;

  if nullif(trim(coalesce(p_customer_phone, '')), '') is not null then
    insert into public.customers(name, phone)
    values ('عميل', trim(p_customer_phone))
    on conflict(phone) do update set phone = excluded.phone
    returning id into v_customer;
  end if;

  -- The unique idempotency key is also protected at INSERT time. A concurrent
  -- duplicate request returns the already-created invoice without reapplying stock.
  -- An offline sale may arrive with a number the device reserved while online: it must be
  -- inside a reserved block and still unused, otherwise the sale is rejected (never renumbered
  -- silently). The identity column needs OVERRIDING SYSTEM VALUE to accept it.
  if p_invoice_number is not null then
    if p_device_code is not null then
      -- A device sale: the number must sit inside a block reserved for THIS device, so a till
      -- can never spend another till's range.
      if not exists (select 1 from public.invoice_number_blocks b
                     where b.device_code = p_device_code
                       and p_invoice_number between b.from_no and b.to_no) then
        raise exception 'رقم الفاتورة % غير محجوز لهذا الجهاز', p_invoice_number;
      end if;
    elsif not exists (select 1 from public.invoice_number_blocks b
                      where p_invoice_number between b.from_no and b.to_no) then
      raise exception 'رقم الفاتورة % غير محجوز لهذا المتجر', p_invoice_number;
    end if;
    if exists (select 1 from public.sales s where s.invoice_number = p_invoice_number) then
      raise exception 'رقم الفاتورة % مستخدم بالفعل', p_invoice_number;
    end if;
    insert into public.sales(
      invoice_number, idempotency_key, seller_id, customer_id, subtotal, discount_percent,
      discount_amount, total, paid, due, coupon_code, coupon_discount
    ) overriding system value
    values (
      p_invoice_number, p_idempotency_key, v_user, v_customer, v_subtotal, p_discount_percent,
      v_discount, v_total, v_paid, v_total - v_paid, v_coupon_code, v_coupon_discount
    )
    on conflict(idempotency_key) do nothing
    returning id, invoice_number into v_sale_id, v_invoice;
  else
    insert into public.sales(
      idempotency_key, seller_id, customer_id, subtotal, discount_percent,
      discount_amount, total, paid, due, coupon_code, coupon_discount
    )
    values (
      p_idempotency_key, v_user, v_customer, v_subtotal, p_discount_percent,
      v_discount, v_total, v_paid, v_total - v_paid, v_coupon_code, v_coupon_discount
    )
    on conflict(idempotency_key) do nothing
    returning id, invoice_number into v_sale_id, v_invoice;
  end if;

  if v_sale_id is not null then
    v_created := true;
  end if;

  if v_sale_id is null then
    select id, invoice_number, total
      into v_sale_id, v_invoice, v_existing_total
    from public.sales
    where idempotency_key = p_idempotency_key;

    if v_sale_id is null then
      raise exception 'تعذر التحقق من الفاتورة السابقة';
    end if;

    return jsonb_build_object(
      'id', v_sale_id,
      'invoice_number', v_invoice,
      'total', v_existing_total,
      'duplicate', true
    );
  end if;

  for item in select value from jsonb_array_elements(p_items)
  loop
    v_variant := (item->>'variant_id')::uuid;
    v_qty := (item->>'quantity')::integer;

    select p.sale_price, p.name, v.barcode, coalesce(pc.cost_price, 0)
      into v_price, v_name, v_barcode, v_cost
    from public.product_variants v
    join public.products p on p.id = v.product_id
    left join public.product_costs pc on pc.product_id = p.id
    where v.id = v_variant and p.is_active = true;

    if current_setting('bartika.agreed_prices', true) = 'on' and (item->>'unit_price') is not null then
      v_price := (item->>'unit_price')::numeric;
    end if;

    v_line := round(v_price * v_qty, 2);

    if v_created and v_coupon_code is not null then
    update public.coupons set used_count = used_count + 1 where code = v_coupon_code;
  end if;

  insert into public.sale_items(
      sale_id, variant_id, product_name_snapshot, barcode_snapshot,
      quantity, unit_price, line_total, discount_amount
    )
    values (
      v_sale_id, v_variant, v_name, v_barcode, v_qty, v_price, v_line,
      case when v_subtotal > 0 then round((v_discount + v_coupon_discount) * (v_line / v_subtotal), 2) else 0 end
    )
    returning id into v_sale_item_id;

    insert into public.sale_item_costs(sale_item_id, unit_cost_snapshot)
    values (v_sale_item_id, v_cost);

    update public.inventory
    set quantity = quantity - v_qty, updated_at = now()
    where variant_id = v_variant and quantity - coalesce(reserved_quantity, 0) >= v_qty;

    if not found then
      raise exception 'تغير المخزون أثناء إتمام البيع؛ أعد المحاولة';
    end if;

    insert into public.stock_movements(
      variant_id, movement_type, quantity_delta, reason, reference_id, actor_id
    )
    values (
      v_variant, 'sale', -v_qty, 'بيع فاتورة ' || v_invoice, v_sale_id, v_user
    );
  end loop;

  for item in select value from jsonb_array_elements(p_payments)
  loop
    if coalesce((item->>'amount')::numeric, 0) > 0 then
      insert into public.payments(sale_id, method, amount, reference)
      values (
        v_sale_id,
        (item->>'method')::public.payment_method,
        (item->>'amount')::numeric,
        nullif(item->>'reference', '')
      );
    end if;
  end loop;

  insert into public.audit_logs(actor_id, action, entity_type, entity_id, details)
  values (
    v_user,
    'create_sale',
    'sale',
    v_sale_id,
    jsonb_build_object(
      'invoice_number', v_invoice,
      'total', v_total,
      'discount_percent', p_discount_percent,
      'coupon_code', v_coupon_code,
      'coupon_discount', v_coupon_discount,
      'paid', v_paid,
      'due', v_total - v_paid
    )
  );

  return jsonb_build_object(
    'id', v_sale_id,
    'invoice_number', v_invoice,
    'total', v_total,
    'paid', v_paid,
    'due', v_total - v_paid,
    'coupon_code', v_coupon_code,
    'coupon_discount', v_coupon_discount
  );
end;
$function$;

create or replace function public.complete_layaway(p_layaway_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_order public.layaway_orders%rowtype;
  v_paid numeric := 0;
  v_items jsonb;
  v_payments jsonb;
  v_sale jsonb;
  v_sale_id uuid;
  v_phone text;
  v_item record;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول';
  end if;

  select * into v_order from public.layaway_orders where id = p_layaway_id for update;
  if not found then
    raise exception 'طلب التقسيط غير موجود';
  end if;
  if v_order.status <> 'open' then
    raise exception 'الطلب مقفول، مش بيتسلم';
  end if;

  select coalesce(sum(amount), 0) into v_paid
  from public.layaway_payments where layaway_id = p_layaway_id;
  if v_paid < v_order.total_amount then
    raise exception 'الطلب لسه عليه باقي، مينفعش يتسلم';
  end if;

  select jsonb_agg(jsonb_build_object('variant_id', variant_id, 'quantity', quantity, 'unit_price', unit_price))
    into v_items
  from public.layaway_items where layaway_id = p_layaway_id;
  if v_items is null then
    raise exception 'مفيش قطع في الطلب';
  end if;

  select jsonb_agg(jsonb_build_object(
           'method', method,
           'amount', amount,
           'reference', coalesce(nullif(trim(reference), ''), 'دفعة تقسيط')
         ))
    into v_payments
  from public.layaway_payments where layaway_id = p_layaway_id;

  select phone into v_phone from public.customers where id = v_order.customer_id;

  -- The pieces were taken off the shelf when the layaway was opened. Give them back before the sale
  -- takes them again, otherwise the same pair leaves the shelf twice and the count never recovers.
  for v_item in select variant_id, quantity from public.layaway_items where layaway_id = p_layaway_id
  loop
    update public.inventory
    set quantity = quantity + v_item.quantity, updated_at = now()
    where variant_id = v_item.variant_id;

    insert into public.stock_movements(variant_id, movement_type, quantity_delta, reason, reference_id, actor_id)
    values (v_item.variant_id, 'layaway_release', v_item.quantity, 'تسليم تقسيط', p_layaway_id, v_user);
  end loop;

  -- The prices agreed when the deposit was taken, not today's catalogue: the sale is priced from
  -- layaway_items, and the switch is local to this transaction so no other sale can use it.
  perform set_config('bartika.agreed_prices', 'on', true);
  v_sale := public.create_sale(gen_random_uuid(), v_items, v_payments, 0, v_phone);
  perform set_config('bartika.agreed_prices', 'off', true);
  v_sale_id := (v_sale ->> 'id')::uuid;

  update public.payments set layaway_id = p_layaway_id where sale_id = v_sale_id;

  -- The sale must add up to what the customer paid towards. If it does not, stop here rather than
  -- hand over a sale whose total disagrees with the layaway.
  if (select total from public.sales where id = v_sale_id) <> v_order.total_amount then
    raise exception 'إجمالي الفاتورة مش مطابق لإجمالي التقسيط';
  end if;

  update public.layaway_orders
  set status = 'completed', completed_sale_id = v_sale_id
  where id = p_layaway_id;

  return jsonb_build_object(
    'sale_id', v_sale_id,
    'invoice_number', v_sale ->> 'invoice_number',
    'total', (select total::text from public.sales where id = v_sale_id)
  );
end;
$$;

revoke all on function public.complete_layaway(uuid) from public;
grant execute on function public.complete_layaway(uuid) to authenticated;
