-- 0060: the customer states how much he is transferring, and the shop records how much
-- actually arrived. Remaining is always total minus what was received.
alter table public.online_orders
  add column if not exists deposit_declared numeric(12,2);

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

  if v_declared is not null and (v_declared < 0 or v_declared > v_order.total) then
    raise exception 'المبلغ المعلن لازم يكون بين العربون المطلوب وإجمالي الطلب';
  end if;
  if v_declared is not null and v_deposit > 0 and v_declared < v_deposit then
    raise exception 'المبلغ المعلن أقل من العربون المطلوب';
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
$function$;

CREATE OR REPLACE FUNCTION public.confirm_online_order_deposit(p_order_id uuid, p_method payment_method, p_reference text, p_idempotency_key uuid, p_amount numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.online_orders%rowtype;
  v_result jsonb;
  v_amount numeric(12,2);
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'تأكيد العربون متاح للأدمن فقط'; end if;
  select * into v_order from public.online_orders where id = p_order_id for update;
  if not found then raise exception 'الطلب غير موجود'; end if;
  if v_order.deposit_required <= 0 then raise exception 'لا يوجد عربون مطلوب لهذا الطلب'; end if;
  if v_order.deposit_status = 'confirmed' then
    return jsonb_build_object('duplicate', true);
  end if;
  v_amount := coalesce(nullif(p_amount, 0), v_order.deposit_required);
  if v_amount <= 0 or v_amount > v_order.total - coalesce(v_order.paid, 0) then
    raise exception 'المبلغ المستلم غير صحيح';
  end if;
  v_result := public.record_online_order_payment(
    p_order_id, v_amount, p_method,
    coalesce(nullif(trim(coalesce(p_reference, '')), ''), v_order.deposit_reference),
    null, p_idempotency_key);
  update public.online_orders
    set deposit_status = 'confirmed', deposit_confirmed_at = now(), updated_at = now()
    where id = p_order_id;
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'confirm_online_order_deposit', 'online_order', p_order_id,
    jsonb_build_object('amount', v_amount, 'method', p_method));
  return v_result;
end;
$function$;
