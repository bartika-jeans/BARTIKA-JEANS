-- Handover: final price + order-level discount (amount or percent), collect the rest, issue the sale invoice.
-- The customer's declared deposit is a suggestion now: any amount from 1 up to the order total is accepted.

CREATE OR REPLACE FUNCTION public.attach_online_order_details(p_idempotency_key uuid, p_lat numeric DEFAULT NULL::numeric, p_lng numeric DEFAULT NULL::numeric, p_location_url text DEFAULT NULL::text, p_deposit_reference text DEFAULT NULL::text, p_deposit_proof_url text DEFAULT NULL::text, p_deposit_declared numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.online_orders%rowtype;
  v_customer uuid;
  v_pct numeric(5,2);
  v_min numeric(12,2);
  v_deposit numeric(12,2);
  v_ref text := nullif(trim(coalesce(p_deposit_reference, '')), '');
  v_url text := nullif(trim(coalesce(p_location_url, '')), '');
  v_proof text := nullif(trim(coalesce(p_deposit_proof_url, '')), '');
  v_declared numeric(12,2) := nullif(p_deposit_declared, 0);
begin
  if p_idempotency_key is null then raise exception 'معرّف الطلب غير صالح'; end if;
  select * into v_order from public.online_orders where idempotency_key = p_idempotency_key for update;
  if not found then raise exception 'الطلب غير موجود'; end if;
  if v_order.status <> 'pending' or v_order.created_at < now() - interval '2 days' then
    raise exception 'لا يمكن تعديل بيانات هذا الطلب';
  end if;
  if p_lat is not null and (p_lat not between -90 and 90 or p_lng is null or p_lng not between -180 and 180) then
    raise exception 'إحداثيات الموقع غير صحيحة';
  end if;
  if v_url is not null and (v_url !~ '^https://' or length(v_url) > 400) then
    raise exception 'رابط الموقع غير صحيح';
  end if;
  if v_ref is not null and length(v_ref) > 120 then raise exception 'مرجع الدفع طويل'; end if;
  if v_proof is not null and (v_proof !~ '^(https://|cld:)' or length(v_proof) > 500) then
    raise exception 'رابط الإثبات غير صحيح';
  end if;
  if v_url is null and p_lat is not null then
    v_url := 'https://www.google.com/maps?q=' || p_lat::text || ',' || p_lng::text;
  end if;

  insert into public.customers(name, phone, address, location_url)
  values (v_order.customer_name, v_order.customer_phone, nullif(v_order.delivery_address, ''), v_url)
  on conflict (phone) do update set
    name = case when public.customers.name = 'عميل' then excluded.name else public.customers.name end,
    address = coalesce(excluded.address, public.customers.address),
    location_url = coalesce(excluded.location_url, public.customers.location_url)
  returning id into v_customer;

  if v_order.deposit_status = 'none' and v_order.deposit_required = 0 then
    select coalesce(s.deposit_percent, 0), coalesce(s.deposit_minimum, 0) into v_pct, v_min
    from public.store_settings s where s.id = 1;
    v_pct := coalesce(v_pct, 0);
    -- percentage with a floor, never more than the order total itself
    v_deposit := least(v_order.total, greatest(round(v_order.total * v_pct / 100, 2), coalesce(v_min, 0)));
  else
    v_pct := v_order.deposit_percent_snapshot;
    v_deposit := v_order.deposit_required;
  end if;

  if v_declared is not null and (v_declared <= 0 or v_declared > v_order.total) then
    raise exception 'المبلغ المعلن لازم يكون أكبر من صفر وحتى إجمالي الطلب';
  end if;

  update public.online_orders set
    customer_id = v_customer,
    delivery_lat = coalesce(p_lat, delivery_lat),
    delivery_lng = coalesce(p_lng, delivery_lng),
    delivery_location_url = coalesce(v_url, delivery_location_url),
    deposit_percent_snapshot = v_pct,
    deposit_required = v_deposit,
    deposit_status = case
      when v_order.deposit_status = 'confirmed' then 'confirmed'
      when v_deposit <= 0 then 'none'
      when v_ref is not null or v_proof is not null then 'submitted'
      else 'waiting' end,
    deposit_reference = case when v_order.deposit_status = 'confirmed' then deposit_reference else coalesce(v_ref, deposit_reference) end,
    deposit_proof_url = case when v_order.deposit_status = 'confirmed' then deposit_proof_url else coalesce(v_proof, deposit_proof_url) end,
    deposit_declared = coalesce(v_declared, deposit_declared),
    deposit_submitted_at = case when (v_ref is not null or v_proof is not null) and v_order.deposit_status <> 'confirmed' then now() else deposit_submitted_at end,
    updated_at = now()
  where id = v_order.id;

  return jsonb_build_object('order_number', v_order.order_number, 'deposit_required', v_deposit,
    'deposit_percent', v_pct, 'customer_id', v_customer);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.fulfill_online_order(p_order_id uuid, p_price_override numeric DEFAULT NULL::numeric, p_discount_amount numeric DEFAULT 0, p_discount_percent numeric DEFAULT 0, p_collect_amount numeric DEFAULT 0, p_collect_method text DEFAULT 'cash'::text, p_collect_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.online_orders%rowtype;
  v_item record;
  v_customer uuid;
  v_sale_id uuid;
  v_sale_item_id uuid;
  v_invoice bigint;
  v_base numeric(12,2);
  v_discount numeric(12,2);
  v_total numeric(12,2);
  v_paid numeric(12,2);
  v_due numeric(12,2);
  v_collect numeric(12,2);
  v_line_share numeric(12,2);
  v_line_discount numeric(12,2);
  v_unit numeric(12,2);
  v_pay record;
  v_storage boolean;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'إتمام التسليم متاح للأدمن فقط';
  end if;

  select * into v_order from public.online_orders where id = p_order_id for update;
  if not found then raise exception 'الطلب غير موجود'; end if;
  if v_order.status = 'fulfilled' then
    select id, invoice_number into v_sale_id, v_invoice from public.sales where source_online_order_id = p_order_id;
    return jsonb_build_object('id', p_order_id, 'sale_id', v_sale_id, 'invoice_number', v_invoice, 'duplicate', true);
  end if;
  if v_order.status <> 'confirmed' then raise exception 'يجب تأكيد الطلب قبل تسليمه'; end if;

  v_base := round(coalesce(nullif(p_price_override, 0), v_order.subtotal), 2);
  if v_base < 0 then raise exception 'سعر البيع غير صحيح'; end if;
  if coalesce(p_discount_amount, 0) < 0 or coalesce(p_discount_percent, 0) < 0 or coalesce(p_discount_percent, 0) > 100 then
    raise exception 'قيمة الخصم غير صحيحة';
  end if;

  v_discount := round(coalesce(p_discount_amount, 0) + v_base * coalesce(p_discount_percent, 0) / 100, 2);
  if v_discount > v_base then raise exception 'الخصم أكبر من سعر البيع'; end if;

  v_total := round(v_base - v_discount + coalesce(v_order.shipping_amount, 0), 2);

  select coalesce(sum(amount), 0) into v_paid from public.online_order_payments where order_id = p_order_id;
  v_collect := round(greatest(coalesce(p_collect_amount, 0), 0), 2);
  if v_collect > 0 and p_collect_method not in ('cash', 'instapay', 'visa') then
    raise exception 'طريقة التحصيل غير صحيحة';
  end if;

  if v_paid + v_collect > v_total + 0.009 then
    raise exception 'المبلغ المحصل أكبر من إجمالي الطلب بعد الخصم؛ رد الفرق أولًا';
  end if;
  v_due := round(v_total - v_paid - v_collect, 2);

  insert into public.customers(name, phone)
  values (v_order.customer_name, v_order.customer_phone)
  on conflict(phone) do update set name = excluded.name
  returning id into v_customer;

  if v_collect > 0 then
    insert into public.online_order_payments(order_id, amount, payment_method, reference, idempotency_key, created_by)
    values (p_order_id, v_collect, p_collect_method::public.payment_method, nullif(trim(coalesce(p_collect_reference, '')), ''), gen_random_uuid(), auth.uid());
  end if;

  insert into public.sales(
    idempotency_key, seller_id, customer_id, source_online_order_id,
    subtotal, shipping_amount, discount_percent, discount_amount, total, paid, due, status
  )
  values (
    v_order.id, auth.uid(), v_customer, p_order_id,
    v_base, coalesce(v_order.shipping_amount, 0), coalesce(p_discount_percent, 0), v_discount,
    v_total, v_paid + v_collect, v_due, 'completed'
  )
  on conflict(source_online_order_id) where source_online_order_id is not null do nothing
  returning id, invoice_number into v_sale_id, v_invoice;

  if v_sale_id is null then
    select id, invoice_number into v_sale_id, v_invoice from public.sales where source_online_order_id = p_order_id;
    if v_sale_id is null then raise exception 'تعذر ربط الطلب بفاتورة المبيعات'; end if;
    return jsonb_build_object('id', p_order_id, 'sale_id', v_sale_id, 'invoice_number', v_invoice, 'duplicate', true);
  end if;

  for v_item in
    select * from public.online_order_items where order_id = p_order_id order by variant_id, id
  loop
    v_line_share := case when v_order.subtotal > 0
      then round(v_base * (v_item.line_total / v_order.subtotal), 2)
      else v_item.line_total end;
    v_line_discount := case when v_base > 0
      then round(v_discount * (v_line_share / v_base), 2)
      else 0 end;
    v_unit := case when v_item.quantity > 0 then round(v_line_share / v_item.quantity, 2) else v_item.unit_price end;

    insert into public.sale_items(
      sale_id, variant_id, product_name_snapshot, barcode_snapshot,
      quantity, unit_price, line_total, discount_amount
    )
    values (
      v_sale_id, v_item.variant_id, v_item.product_name_snapshot,
      coalesce(v_item.barcode_snapshot, ''), v_item.quantity,
      v_unit, v_line_share, v_line_discount
    )
    returning id into v_sale_item_id;

    if v_item.unit_cost_snapshot is not null then
      insert into public.sale_item_costs(sale_item_id, unit_cost_snapshot)
      values (v_sale_item_id, v_item.unit_cost_snapshot);
    end if;

    select (availability = 'storage') into v_storage from public.product_variants where id = v_item.variant_id;
    v_storage := coalesce(v_storage, false);

    if v_storage then
      update public.inventory
      set quantity = greatest(0, quantity - v_item.quantity),
          reserved_quantity = greatest(0, reserved_quantity - v_item.quantity),
          updated_at = now()
      where variant_id = v_item.variant_id;
    else
      update public.inventory
      set quantity = quantity - v_item.quantity,
          reserved_quantity = greatest(0, reserved_quantity - v_item.quantity),
          updated_at = now()
      where variant_id = v_item.variant_id
        and quantity >= v_item.quantity;
      if not found then
        raise exception 'تعذر خصم الكمية من المخزون؛ راجع المخزون';
      end if;
    end if;

    insert into public.stock_movements(variant_id, movement_type, quantity_delta, reason, reference_id, actor_id)
    values (v_item.variant_id, 'sale', -v_item.quantity,
      'طلب متجر إلكتروني #' || v_order.order_number || ' / فاتورة ' || v_invoice, v_sale_id, auth.uid());
  end loop;

  for v_pay in select * from public.online_order_payments where order_id = p_order_id
  loop
    insert into public.payments(sale_id, method, amount, reference, cash_session_id)
    values (v_sale_id, v_pay.payment_method, v_pay.amount, v_pay.reference, v_pay.cash_session_id);
  end loop;

  update public.online_orders
  set status = 'fulfilled', paid = v_paid + v_collect, due = v_due,
      payment_status = case when v_due <= 0.009 then 'paid' else 'partial' end,
      updated_at = now()
  where id = p_order_id;

  insert into public.audit_logs(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'fulfill_online_order', 'online_order', p_order_id,
    jsonb_build_object('order_number', v_order.order_number, 'sale_id', v_sale_id, 'invoice_number', v_invoice,
      'base', v_base, 'discount_amount', v_discount, 'discount_percent', p_discount_percent,
      'shipping', v_order.shipping_amount, 'total', v_total, 'paid', v_paid + v_collect, 'due', v_due));

  return jsonb_build_object('id', p_order_id, 'order_number', v_order.order_number, 'status', 'fulfilled',
    'sale_id', v_sale_id, 'invoice_number', v_invoice, 'total', v_total, 'due', v_due, 'duplicate', false);
end;
$function$
;
