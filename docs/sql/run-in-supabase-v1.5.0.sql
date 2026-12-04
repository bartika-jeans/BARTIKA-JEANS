-- BARTIKA v1.5.0: paste this whole file in Supabase > SQL Editor > Run.
-- Additive only: new columns, one index, new functions. Nothing is dropped or rewritten.
-- Safe to run more than once (idempotent). Covers migrations 0046, 0047, 0048, 0049 and 0050.

-- ===== 20261130090000_0046_set_sale_customer_name.sql =====
-- Additive: lets POS store the real customer name for the customer linked to a sale.
-- create_sale is NOT changed. The function only renames a customer whose name is still
-- the auto-created placeholder 'عميل'; real names are never overwritten.
create or replace function public.set_sale_customer_name(p_sale_id uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_seller uuid;
  v_customer uuid;
  v_name text := nullif(trim(coalesce(p_name, '')), '');
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول';
  end if;
  select role::text into v_role from public.profiles where id = auth.uid() and is_active = true;
  if v_role is null or v_role not in ('admin', 'seller') then
    raise exception 'غير مصرح';
  end if;
  if v_name is null then
    return;
  end if;
  if char_length(v_name) > 120 then
    raise exception 'الاسم طويل جدًا';
  end if;
  select seller_id, customer_id into v_seller, v_customer from public.sales where id = p_sale_id;
  if not found then
    raise exception 'الفاتورة غير موجودة';
  end if;
  if v_role <> 'admin' and v_seller <> auth.uid() then
    raise exception 'غير مصرح';
  end if;
  if v_customer is null then
    return;
  end if;
  update public.customers set name = v_name where id = v_customer and name = 'عميل';
end;
$$;

revoke all on function public.set_sale_customer_name(uuid, text) from public, anon;
grant execute on function public.set_sale_customer_name(uuid, text) to authenticated;

-- ===== 20261130091000_0047_store_settings_receipt_config.sql =====
-- Additive: admin-controlled receipt/invoice layout. Nothing is dropped or rewritten.
alter table public.store_settings
  add column if not exists receipt_config jsonb not null default '{}'::jsonb;

-- ===== 20261201220000_0048_sales_offline_ref.sql =====
-- Additive: remember the provisional number (OFF-A-0001) printed on an offline receipt.
-- No existing column, function or policy is changed. create_sale is NOT touched.
alter table public.sales add column if not exists offline_ref text;
create index if not exists sales_offline_ref_idx on public.sales(offline_ref);

create or replace function public.set_sale_offline_ref(p_sale_id uuid, p_ref text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_seller uuid;
  v_ref text := nullif(trim(coalesce(p_ref, '')), '');
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول';
  end if;
  select role::text into v_role from public.profiles where id = auth.uid() and is_active = true;
  if v_role is null or v_role not in ('admin', 'seller') then
    raise exception 'غير مصرح';
  end if;
  if v_ref is null then
    return;
  end if;
  if v_ref !~ '^OFF-[A-Z0-9]{1,4}-[0-9]{4,}$' then
    raise exception 'رقم مؤقت غير صالح';
  end if;
  select seller_id into v_seller from public.sales where id = p_sale_id;
  if not found then
    raise exception 'الفاتورة غير موجودة';
  end if;
  if v_role <> 'admin' and v_seller <> auth.uid() then
    raise exception 'غير مصرح';
  end if;
  -- Set once only: never overwrite an existing reference.
  update public.sales set offline_ref = v_ref where id = p_sale_id and offline_ref is null;
end;
$$;

revoke all on function public.set_sale_offline_ref(uuid, text) from public, anon;
grant execute on function public.set_sale_offline_ref(uuid, text) to authenticated;

-- ===== 20261201230000_0049_online_checkout_deposit_customers.sql =====
-- Additive: online checkout details (location, customer link, deposit). Nothing is dropped or rewritten.
-- create_online_order / set_online_order_status / record_online_order_payment are NOT changed.
alter table public.store_settings
  add column if not exists deposit_percent numeric(5,2) not null default 0
  check (deposit_percent >= 0 and deposit_percent <= 100);

alter table public.customers
  add column if not exists address text,
  add column if not exists location_url text;

alter table public.online_orders
  add column if not exists customer_id uuid references public.customers(id) on delete set null,
  add column if not exists delivery_lat numeric(9,6),
  add column if not exists delivery_lng numeric(9,6),
  add column if not exists delivery_location_url text,
  add column if not exists deposit_percent_snapshot numeric(5,2) not null default 0,
  add column if not exists deposit_required numeric(12,2) not null default 0,
  add column if not exists deposit_status text not null default 'none'
    check (deposit_status in ('none','waiting','submitted','confirmed')),
  add column if not exists deposit_reference text,
  add column if not exists deposit_proof_url text,
  add column if not exists deposit_submitted_at timestamptz,
  add column if not exists deposit_confirmed_at timestamptz;

create index if not exists online_orders_customer_idx on public.online_orders(customer_id);

-- Public: the deposit percentage only (0 = no deposit).
create or replace function public.get_public_checkout_settings()
returns table (deposit_percent numeric)
language sql stable security definer set search_path = ''
as $$ select coalesce((select s.deposit_percent from public.store_settings s where s.id = 1), 0); $$;
revoke all on function public.get_public_checkout_settings() from public;
grant execute on function public.get_public_checkout_settings() to anon, authenticated;

-- Public, called right after create_online_order with the same secret idempotency key.
-- Links the order to a customer record by phone (match or create), stores the shared location,
-- computes the deposit from the current setting, and records a submitted payment reference.
-- Works only while the order is pending and unpaid; never overwrites a real customer name.
create or replace function public.attach_online_order_details(
  p_idempotency_key uuid,
  p_lat numeric default null,
  p_lng numeric default null,
  p_location_url text default null,
  p_deposit_reference text default null,
  p_deposit_proof_url text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_order public.online_orders%rowtype;
  v_customer uuid;
  v_pct numeric(5,2);
  v_deposit numeric(12,2);
  v_ref text := nullif(trim(coalesce(p_deposit_reference, '')), '');
  v_url text := nullif(trim(coalesce(p_location_url, '')), '');
  v_proof text := nullif(trim(coalesce(p_deposit_proof_url, '')), '');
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
  -- 'cld:' marks a private Cloudinary asset id (uploaded with type=authenticated), 'https://' an external link.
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
    select coalesce(s.deposit_percent, 0) into v_pct from public.store_settings s where s.id = 1;
    v_pct := coalesce(v_pct, 0);
    v_deposit := round(v_order.total * v_pct / 100, 2);
  else
    v_pct := v_order.deposit_percent_snapshot;
    v_deposit := v_order.deposit_required;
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
    deposit_submitted_at = case when (v_ref is not null or v_proof is not null) and v_order.deposit_status <> 'confirmed' then now() else deposit_submitted_at end,
    updated_at = now()
  where id = v_order.id;

  return jsonb_build_object('order_number', v_order.order_number, 'deposit_required', v_deposit,
    'deposit_percent', v_pct, 'customer_id', v_customer);
end;
$$;
revoke all on function public.attach_online_order_details(uuid,numeric,numeric,text,text,text) from public;
grant execute on function public.attach_online_order_details(uuid,numeric,numeric,text,text,text) to anon, authenticated;

-- Admin: confirm the deposit was received. Records it in the existing payment ledger
-- (so due/paid stay correct) and marks the deposit confirmed.
create or replace function public.confirm_online_order_deposit(
  p_order_id uuid,
  p_method public.payment_method,
  p_reference text,
  p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_order public.online_orders%rowtype;
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'تأكيد العربون متاح للأدمن فقط'; end if;
  select * into v_order from public.online_orders where id = p_order_id for update;
  if not found then raise exception 'الطلب غير موجود'; end if;
  if v_order.deposit_required <= 0 then raise exception 'لا يوجد عربون مطلوب لهذا الطلب'; end if;
  if v_order.deposit_status = 'confirmed' then
    return jsonb_build_object('duplicate', true);
  end if;
  v_result := public.record_online_order_payment(
    p_order_id, v_order.deposit_required, p_method,
    coalesce(nullif(trim(coalesce(p_reference, '')), ''), v_order.deposit_reference),
    null, p_idempotency_key);
  update public.online_orders
    set deposit_status = 'confirmed', deposit_confirmed_at = now(), updated_at = now()
    where id = p_order_id;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'confirm_online_order_deposit', 'online_order', p_order_id,
    jsonb_build_object('amount', v_order.deposit_required, 'method', p_method));
  return v_result;
end;
$$;
revoke all on function public.confirm_online_order_deposit(uuid, public.payment_method, text, uuid) from public;
grant execute on function public.confirm_online_order_deposit(uuid, public.payment_method, text, uuid) to authenticated;


-- ===== 20261202010000_0050_keep_shift_open.sql =====
-- The shift stays open until the admin closes it.
-- Before: any sale without an open cash session was refused with
--   'يجب فتح وردية نقدية قبل إصدار فاتورة البيع'.
-- Now: the sale opens the shift automatically, carrying the previous close's counted cash
-- (or 0 when there is none), and only an explicit close ends the shift. Nothing is dropped.

-- One open shift per seller, enforced by the database instead of by convention.
create unique index if not exists cash_sessions_one_open_per_seller
  on public.cash_sessions (seller_id)
  where status = 'open';

-- Returns the seller's open shift, opening one when needed.
create or replace function public.ensure_open_cash_session(p_seller uuid default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seller uuid := coalesce(p_seller, auth.uid());
  v_session uuid;
  v_carry numeric;
begin
  if v_seller is null then
    raise exception 'يجب تسجيل الدخول';
  end if;

  select id into v_session
  from public.cash_sessions
  where seller_id = v_seller and status = 'open'
  order by opened_at desc
  limit 1;

  if v_session is not null then
    return v_session;
  end if;

  -- Opening cash of a new shift = what was counted at the last close of this seller.
  select coalesce(counted_cash, expected_cash, 0) into v_carry
  from public.cash_sessions
  where seller_id = v_seller and status = 'closed'
  order by closed_at desc nulls last
  limit 1;

  insert into public.cash_sessions (seller_id, opening_cash)
  values (v_seller, coalesce(v_carry, 0))
  returning id into v_session;

  return v_session;
end;
$$;

revoke all on function public.ensure_open_cash_session(uuid) from public, anon;
grant execute on function public.ensure_open_cash_session(uuid) to authenticated;

-- The sale trigger no longer refuses a sale: it attaches the open shift, opening one if needed.
create or replace function public.attach_sale_to_open_cash_session()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session_id uuid;
begin
  if new.cash_session_id is null then
    select id into v_session_id
    from public.cash_sessions
    where seller_id = new.seller_id and status = 'open'
    for update;

    if v_session_id is null then
      v_session_id := public.ensure_open_cash_session(new.seller_id);
    end if;
  else
    select id into v_session_id
    from public.cash_sessions
    where id = new.cash_session_id
      and seller_id = new.seller_id
      and status = 'open'
    for update;
  end if;

  if v_session_id is null then
    raise exception 'تعذر فتح وردية نقدية لهذا المستخدم';
  end if;

  new.cash_session_id := v_session_id;
  return new;
end;
$$;

revoke all on function public.attach_sale_to_open_cash_session() from public, anon, authenticated;

