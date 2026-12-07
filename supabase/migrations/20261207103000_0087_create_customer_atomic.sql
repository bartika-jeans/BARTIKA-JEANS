-- One transaction for a customer file and its credit limit.
-- The screen used to insert the customer and then set the limit in two calls: when the
-- second one failed, the customer existed with no limit while the person saw an error.

create or replace function public.create_customer(
  p_name text,
  p_phone text default null,
  p_email text default null,
  p_address text default null,
  p_notes text default null,
  p_credit_limit numeric default 0
) returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_limit numeric(12,2);
begin
  if not public.is_admin() then raise exception 'إضافة العميل متاحة للأدمن فقط'; end if;
  if coalesce(btrim(p_name),'') = '' then raise exception 'اسم العميل مطلوب'; end if;
  v_limit := coalesce(p_credit_limit, 0);
  if v_limit < 0 or v_limit > 100000000 then raise exception 'حد الائتمان غير صحيح'; end if;

  insert into public.customers(name, phone, email, address, notes)
  values (btrim(p_name), nullif(btrim(coalesce(p_phone,'')),''), nullif(btrim(coalesce(p_email,'')),''),
          nullif(btrim(coalesce(p_address,'')),''), nullif(btrim(coalesce(p_notes,'')),''))
  returning id into v_id;

  insert into public.customer_credit_accounts(customer_id, credit_limit, updated_by, updated_at)
  values (v_id, v_limit, auth.uid(), now())
  on conflict (customer_id) do update
    set credit_limit = excluded.credit_limit,
        updated_by = excluded.updated_by,
        updated_at = now();

  return v_id;
end $$;

revoke all on function public.create_customer(text, text, text, text, text, numeric) from public;
grant execute on function public.create_customer(text, text, text, text, text, numeric) to authenticated;
