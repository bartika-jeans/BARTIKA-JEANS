-- Store credit on returns: the cashier chooses, at return time, between cash back
-- (or a transfer) and credit the customer keeps with the shop.
--
-- Credit is a signed ledger, never a mutable balance column: a positive row is credit
-- granted on a return, a negative row is credit spent on a sale. The balance is the sum,
-- so every pound of credit has a row, a reason, an actor and a document behind it.
--
-- The payment_method enum gains 'store_credit' so a sale can be settled with it and an
-- exchange settlement can be recorded as a credit refund. Enum values are added in their
-- own statement because PostgreSQL will not let a new value be used in the same
-- transaction that creates it.

alter type public.payment_method add value if not exists 'store_credit';

create table if not exists public.store_credit_entries (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  amount numeric(12,2) not null check (amount <> 0),
  kind text not null check (kind in ('return_credit', 'redeem', 'adjust')),
  sale_id uuid references public.sales(id) on delete set null,
  exchange_id uuid references public.exchanges(id) on delete set null,
  note text,
  created_by uuid,
  created_at timestamp with time zone not null default now()
);

create index if not exists store_credit_entries_customer_idx
  on public.store_credit_entries(customer_id, created_at desc);

alter table public.store_credit_entries enable row level security;
revoke all on public.store_credit_entries from anon, authenticated;
grant select on public.store_credit_entries to authenticated;
drop policy if exists "store credit read" on public.store_credit_entries;
create policy "store credit read" on public.store_credit_entries
  for select to authenticated using (true);

create or replace view public.customer_store_credit as
  select customer_id, sum(amount)::numeric(12,2) as balance, max(created_at) as last_movement_at
  from public.store_credit_entries
  group by customer_id;
grant select on public.customer_store_credit to authenticated;

CREATE OR REPLACE FUNCTION public.process_sale_exchange(p_original_sale_id uuid, p_reason text, p_exchange_type text, p_items jsonb, p_settlement_method payment_method DEFAULT NULL::payment_method, p_settlement_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid := auth.uid();
  v_role text;
  v_sale public.sales%rowtype;
  v_exchange_id uuid;
  v_item jsonb;
  v_sale_item public.sale_items%rowtype;
  v_sale_item_id uuid;
  v_qty integer;
  v_used integer;
  v_available integer;
  v_replacement_variant_id uuid;
  v_replacement_price numeric(12,2);
  v_return_value numeric(12,2) := 0;
  v_replacement_value numeric(12,2) := 0;
  v_price_difference numeric(12,2) := 0;
  v_lock_ids uuid[];
  v_locked_count integer := 0;
  v_expected_count integer := 0;
  v_lock record;
  v_line record;
  v_cash_session_id uuid;
  v_direction text;
  v_exchange_days integer := 3;
begin
  if v_user is null then
    raise exception 'يجب تسجيل الدخول';
  end if;

  select role::text
    into v_role
  from public.profiles
  where id = v_user and is_active = true;

  if v_role is null or v_role not in ('admin', 'seller') then
    raise exception 'الاستبدال متاح للأدمن والبائعين النشطين فقط';
  end if;

  if length(trim(coalesce(p_reason, ''))) < 4
     or length(trim(p_reason)) > 500 then
    raise exception 'اكتب سبب الاستبدال بصورة صحيحة';
  end if;

  if jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 50 then
    raise exception 'اختر بندًا واحدًا على الأقل وبحد أقصى 50 بندًا';
  end if;

  -- Serialize all exchanges against this invoice.
  select *
    into v_sale
  from public.sales
  where id = p_original_sale_id
  for update;

  if not found or v_sale.status <> 'completed' then
    raise exception 'الفاتورة الأصلية غير موجودة أو ملغاة';
  end if;

  -- SECURITY DEFINER bypasses table RLS, so enforce seller ownership here.
  if v_role = 'seller' and v_sale.seller_id <> v_user then
    raise exception 'لا يمكنك استبدال فاتورة بائع آخر';
  end if;

  if p_exchange_type not in ('voluntary', 'defect', 'nonconforming') then
    raise exception 'نوع الاستبدال غير صحيح';
  end if;

  if p_exchange_type = 'voluntary' then
    select coalesce(exchange_days, 3)
      into v_exchange_days
    from public.store_settings
    where id = 1;

    if now() > v_sale.created_at + make_interval(days => coalesce(v_exchange_days, 3)) then
      raise exception 'انتهت مدة الاستبدال الطوعي المحددة في إعدادات المتجر';
    end if;
  end if;

  if v_sale.due > 0.01 then
    raise exception 'يجب تسوية باقي الفاتورة الأصلية قبل الاستبدال؛ دعم الذمم أثناء الاستبدال لم يُفعّل بعد';
  end if;

  -- Legacy exchanges without line references cannot be safely apportioned.
  if exists (
    select 1
    from public.exchanges e
    join public.exchange_items ei on ei.exchange_id = e.id
    where e.original_sale_id = p_original_sale_id
      and ei.original_sale_item_id is null
  ) then
    raise exception 'توجد عمليات استبدال قديمة غير مرتبطة ببند فاتورة؛ يلزم مراجعتها إداريًا أولًا';
  end if;

  if exists (
    select 1
    from (
      select (entry.value->>'sale_item_id')::uuid as sale_item_id,
             count(*) as item_count
      from jsonb_array_elements(p_items) as entry(value)
      group by (entry.value->>'sale_item_id')::uuid
    ) duplicates
    where item_count > 1
  ) then
    raise exception 'لا تكرر بند الفاتورة نفسه؛ اجمع الكمية في سطر واحد';
  end if;

  -- Validate original sale lines, returned quantities, and current replacement prices.
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    if nullif(v_item->>'sale_item_id', '') is null
       or nullif(v_item->>'quantity', '') is null then
      raise exception 'بيانات بند المرتجع غير مكتملة';
    end if;

    v_sale_item_id := (v_item->>'sale_item_id')::uuid;
    v_qty := (v_item->>'quantity')::integer;

    if v_qty <= 0 then
      raise exception 'كمية المرتجع يجب أن تكون أكبر من صفر';
    end if;

    select *
      into v_sale_item
    from public.sale_items
    where id = v_sale_item_id
      and sale_id = p_original_sale_id
    for update;

    if not found then
      raise exception 'بند المرتجع لا ينتمي إلى الفاتورة الأصلية';
    end if;

    select coalesce(sum(ei.quantity), 0)
      into v_used
    from public.exchange_items ei
    join public.exchanges e on e.id = ei.exchange_id
    where ei.original_sale_item_id = v_sale_item_id
      and e.status = 'completed';

    v_available := v_sale_item.quantity - v_used;
    if v_qty > v_available then
      raise exception 'كمية المرتجع أكبر من الكمية المتبقية في الفاتورة لهذا الصنف';
    end if;

    v_return_value := v_return_value
      + round(
          ((v_sale_item.line_total - v_sale_item.discount_amount)
            / v_sale_item.quantity) * v_qty,
          2
        );

    v_replacement_variant_id :=
      nullif(v_item->>'replacement_variant_id', '')::uuid;

    if v_replacement_variant_id is not null then
      select p.sale_price
        into v_replacement_price
      from public.product_variants v
      join public.products p on p.id = v.product_id
      where v.id = v_replacement_variant_id
        and p.is_active = true;

      if not found then
        raise exception 'الصنف البديل غير موجود أو غير نشط';
      end if;

      v_replacement_value := v_replacement_value
        + round(v_replacement_price * v_qty, 2);
    end if;
  end loop;

  v_price_difference := round(v_replacement_value - v_return_value, 2);

  if v_price_difference <> 0 and p_settlement_method is null then
    raise exception 'يجب تحديد وسيلة تحصيل فرق السعر أو رد المبلغ';
  end if;

  if v_price_difference = 0 and p_settlement_method is not null then
    raise exception 'لا توجد تسوية مالية مطلوبة لأن فرق السعر يساوي صفرًا';
  end if;

  if p_settlement_method = 'cash' then
    select id
      into v_cash_session_id
    from public.cash_sessions
    where seller_id = v_user
      and status = 'open'
    for update;

    if v_cash_session_id is null then
      raise exception 'افتح وردية نقدية قبل تحصيل فرق السعر أو رد نقدية';
    end if;
  elsif p_settlement_method is not null then
    v_cash_session_id := null;
  end if;

  -- Store credit is money the shop owes the customer, so it can only be given on a
  -- refund, never used to collect an extra amount, and it needs a customer to sit on.
  if p_settlement_method = 'store_credit' then
    if v_price_difference > 0 then
      raise exception 'رصيد المتجر يُرد للعميل فقط؛ فرق السعر الزائد يُحصل نقدًا أو تحويلًا';
    end if;
    if v_sale.customer_id is null then
      raise exception 'الفاتورة الأصلية بدون عميل؛ سجّل العميل أولًا لرد المبلغ رصيدًا';
    end if;
  end if;

  -- Lock every affected stock row once and in deterministic UUID order.
  select array_agg(distinct variants.variant_id order by variants.variant_id)
    into v_lock_ids
  from (
    select si.variant_id
    from jsonb_array_elements(p_items) as entry(value)
    join public.sale_items si
      on si.id = (entry.value->>'sale_item_id')::uuid
    union all
    select nullif(entry.value->>'replacement_variant_id', '')::uuid
    from jsonb_array_elements(p_items) as entry(value)
    where nullif(entry.value->>'replacement_variant_id', '') is not null
  ) variants;

  select count(*)
    into v_expected_count
  from unnest(coalesce(v_lock_ids, array[]::uuid[])) ids(variant_id);

  for v_lock in
    select i.variant_id, i.quantity
    from public.inventory i
    where i.variant_id = any(coalesce(v_lock_ids, array[]::uuid[]))
    order by i.variant_id
    for update
  loop
    v_locked_count := v_locked_count + 1;
  end loop;

  if v_locked_count <> v_expected_count then
    raise exception 'سجل المخزون غير مكتمل لأحد المقاسات أو الألوان';
  end if;

  -- Confirm the net result cannot make any replacement stock negative.
  for v_line in
    with requested as (
      select
        si.variant_id as returned_variant_id,
        nullif(entry.value->>'replacement_variant_id', '')::uuid as replacement_variant_id,
        (entry.value->>'quantity')::integer as quantity
      from jsonb_array_elements(p_items) as entry(value)
      join public.sale_items si
        on si.id = (entry.value->>'sale_item_id')::uuid
    ),
    movements as (
      select returned_variant_id as variant_id, quantity as delta
      from requested
      union all
      select replacement_variant_id as variant_id, -quantity as delta
      from requested
      where replacement_variant_id is not null
    )
    select m.variant_id, sum(m.delta)::integer as net_delta
    from movements m
    group by m.variant_id
    order by m.variant_id
  loop
    select quantity
      into v_available
    from public.inventory
    where variant_id = v_line.variant_id;

    if v_available + v_line.net_delta < 0 then
      raise exception 'المخزون غير كافٍ للصنف البديل';
    end if;
  end loop;

  insert into public.exchanges(
    original_sale_id,
    created_by,
    reason,
    status,
    price_difference,
    exchange_type
  )
  values (
    p_original_sale_id,
    v_user,
    trim(p_reason),
    'completed',
    v_price_difference,
    p_exchange_type
  )
  returning id into v_exchange_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_sale_item_id := (v_item->>'sale_item_id')::uuid;
    v_qty := (v_item->>'quantity')::integer;

    insert into public.exchange_items(
      exchange_id,
      original_sale_item_id,
      returned_variant_id,
      replacement_variant_id,
      quantity
    )
    select
      v_exchange_id,
      si.id,
      si.variant_id,
      nullif(v_item->>'replacement_variant_id', '')::uuid,
      v_qty
    from public.sale_items si
    where si.id = v_sale_item_id;
  end loop;

  -- Put all returned items back first, so a same-variant exchange can reuse
  -- the returned unit without creating a transient negative quantity.
  for v_line in
    select si.variant_id, sum((entry.value->>'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry(value)
    join public.sale_items si
      on si.id = (entry.value->>'sale_item_id')::uuid
    group by si.variant_id
    order by si.variant_id
  loop
    update public.inventory
      set quantity = quantity + v_line.quantity,
          updated_at = now()
    where variant_id = v_line.variant_id;

    insert into public.stock_movements(
      variant_id, movement_type, quantity_delta, reason, reference_id, actor_id
    )
    values (
      v_line.variant_id,
      'exchange_in',
      v_line.quantity,
      'مرتجع/استبدال للفاتورة ' || v_sale.invoice_number,
      v_exchange_id,
      v_user
    );
  end loop;

  for v_line in
    select
      nullif(entry.value->>'replacement_variant_id', '')::uuid as variant_id,
      sum((entry.value->>'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry(value)
    where nullif(entry.value->>'replacement_variant_id', '') is not null
    group by nullif(entry.value->>'replacement_variant_id', '')::uuid
    order by nullif(entry.value->>'replacement_variant_id', '')::uuid
  loop
    update public.inventory
      set quantity = quantity - v_line.quantity,
          updated_at = now()
    where variant_id = v_line.variant_id
      and quantity >= v_line.quantity;

    if not found then
      raise exception 'تغير مخزون الصنف البديل أثناء اعتماد العملية؛ أعد المحاولة';
    end if;

    insert into public.stock_movements(
      variant_id, movement_type, quantity_delta, reason, reference_id, actor_id
    )
    values (
      v_line.variant_id,
      'exchange_out',
      -v_line.quantity,
      'صرف بديل للفاتورة ' || v_sale.invoice_number,
      v_exchange_id,
      v_user
    );
  end loop;

  if v_price_difference <> 0 then
    v_direction := case
      when v_price_difference > 0 then 'collect'
      else 'refund'
    end;

    insert into public.exchange_settlements(
      exchange_id,
      direction,
      payment_method,
      amount,
      reference,
      cash_session_id,
      created_by
    )
    values (
      v_exchange_id,
      v_direction,
      p_settlement_method,
      abs(v_price_difference),
      nullif(trim(coalesce(p_settlement_reference, '')), ''),
      v_cash_session_id,
      v_user
    );

    if p_settlement_method = 'store_credit' then
      insert into public.store_credit_entries(customer_id, amount, kind, exchange_id, note, created_by)
      values (
        v_sale.customer_id,
        abs(v_price_difference),
        'return_credit',
        v_exchange_id,
        'رصيد مرتجع فاتورة ' || v_sale.invoice_number,
        v_user
      );
    end if;
  end if;

  insert into public.audit_logs(actor_id, action, entity_type, entity_id, details)
  values (
    v_user,
    'process_sale_exchange',
    'exchange',
    v_exchange_id,
    jsonb_build_object(
      'original_sale_id', p_original_sale_id,
      'invoice_number', v_sale.invoice_number,
      'exchange_type', p_exchange_type,
      'price_difference', v_price_difference,
      'settlement_method', p_settlement_method,
      'settlement_direction', case
        when v_price_difference > 0 then 'collect'
        when v_price_difference < 0 then 'refund'
        else 'none'
      end,
      'items', p_items
    )
  );

  return jsonb_build_object(
    'exchange_id', v_exchange_id,
    'original_sale_id', p_original_sale_id,
    'invoice_number', v_sale.invoice_number,
    'price_difference', v_price_difference,
    'settlement_direction', case
      when v_price_difference > 0 then 'collect'
      when v_price_difference < 0 then 'refund'
      else 'none'
    end,
    'settlement_amount', abs(v_price_difference),
    'settlement_method', p_settlement_method
  );
end;
$function$;



CREATE OR REPLACE FUNCTION public.create_sale(p_idempotency_key uuid, p_items jsonb, p_payments jsonb, p_discount_percent numeric DEFAULT 0, p_customer_phone text DEFAULT NULL::text, p_invoice_number bigint DEFAULT NULL::bigint, p_device_code text DEFAULT NULL::text)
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

    v_subtotal := v_subtotal + round(v_price * v_qty, 2);
  end loop;

  v_discount := round(v_subtotal * p_discount_percent / 100, 2);
  v_total := v_subtotal - v_discount;

  if exists (
    select 1
    from jsonb_array_elements(p_payments) as entry(value)
    where coalesce((entry.value->>'amount')::numeric, 0) <= 0
       or coalesce(entry.value->>'method', '') not in ('cash', 'instapay', 'visa', 'store_credit')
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

  -- Paying with store credit needs a customer to charge it to, and the balance must cover it.
  if exists (
    select 1 from jsonb_array_elements(p_payments) as entry(value)
    where entry.value->>'method' = 'store_credit'
  ) then
    if v_customer is null then
      raise exception 'رصيد المتجر يحتاج عميلًا على الفاتورة؛ أدخل رقم العميل';
    end if;
    if (
      select coalesce(sum((entry.value->>'amount')::numeric), 0)
      from jsonb_array_elements(p_payments) as entry(value)
      where entry.value->>'method' = 'store_credit'
    ) > coalesce((select sum(amount) from public.store_credit_entries where customer_id = v_customer), 0) then
      raise exception 'رصيد العميل لا يكفي لهذه الفاتورة';
    end if;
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
      discount_amount, total, paid, due
    ) overriding system value
    values (
      p_invoice_number, p_idempotency_key, v_user, v_customer, v_subtotal, p_discount_percent,
      v_discount, v_total, v_paid, v_total - v_paid
    )
    on conflict(idempotency_key) do nothing
    returning id, invoice_number into v_sale_id, v_invoice;
  else
    insert into public.sales(
      idempotency_key, seller_id, customer_id, subtotal, discount_percent,
      discount_amount, total, paid, due
    )
    values (
      p_idempotency_key, v_user, v_customer, v_subtotal, p_discount_percent,
      v_discount, v_total, v_paid, v_total - v_paid
    )
    on conflict(idempotency_key) do nothing
    returning id, invoice_number into v_sale_id, v_invoice;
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

    v_line := round(v_price * v_qty, 2);

    insert into public.sale_items(
      sale_id, variant_id, product_name_snapshot, barcode_snapshot,
      quantity, unit_price, line_total, discount_amount
    )
    values (
      v_sale_id, v_variant, v_name, v_barcode, v_qty, v_price, v_line,
      case when v_subtotal > 0 then round(v_discount * (v_line / v_subtotal), 2) else 0 end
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

      if item->>'method' = 'store_credit' then
        insert into public.store_credit_entries(customer_id, amount, kind, sale_id, note, created_by)
        values (
          v_customer,
          -((item->>'amount')::numeric),
          'redeem',
          v_sale_id,
          'سداد من رصيد المتجر للفاتورة ' || v_invoice,
          v_user
        );
      end if;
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
      'paid', v_paid,
      'due', v_total - v_paid
    )
  );

  return jsonb_build_object(
    'id', v_sale_id,
    'invoice_number', v_invoice,
    'total', v_total,
    'paid', v_paid,
    'due', v_total - v_paid
  );
end;
$function$;

