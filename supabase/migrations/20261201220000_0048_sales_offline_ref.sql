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
