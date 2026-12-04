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
