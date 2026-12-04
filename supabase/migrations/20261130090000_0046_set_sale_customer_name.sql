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
