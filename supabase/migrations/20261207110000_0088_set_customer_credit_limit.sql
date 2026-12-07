-- One transaction for the credit-limit check and the write.
-- The screen used to sum the customer's outstanding balance and then write the new limit in a
-- second call: a sale landing between the two could leave a limit below what the customer owes.

create or replace function public.set_customer_credit_limit(
  p_customer_id uuid,
  p_credit_limit numeric
) returns numeric language plpgsql security definer set search_path=public as $$
declare v_outstanding numeric(14,2); v_limit numeric(12,2);
begin
  if not public.is_admin() then raise exception 'تعديل حد الائتمان متاح للأدمن فقط'; end if;
  if p_customer_id is null then raise exception 'ملف العميل غير صحيح'; end if;
  v_limit := coalesce(p_credit_limit, -1);
  if v_limit < 0 or v_limit > 100000000 then raise exception 'حد الائتمان غير صحيح'; end if;
  if not exists (select 1 from public.customers where id = p_customer_id) then
    raise exception 'ملف العميل غير موجود';
  end if;

  -- The sale trigger locks this same row before it sums the balance, so holding it here keeps a
  -- concurrent credit sale from slipping between the check and the write.
  insert into public.customer_credit_accounts(customer_id) values (p_customer_id)
  on conflict (customer_id) do nothing;
  perform 1 from public.customer_credit_accounts where customer_id = p_customer_id for update;

  select coalesce(sum(due), 0) into v_outstanding
  from public.sales where customer_id = p_customer_id and status = 'completed';

  if v_limit < v_outstanding then
    raise exception 'لا يمكن خفض حد الائتمان عن الرصيد المستحق الحالي: % ج.م',
      to_char(v_outstanding, 'FM999999999990.00');
  end if;

  update public.customer_credit_accounts
     set credit_limit = v_limit, updated_by = auth.uid(), updated_at = now()
   where customer_id = p_customer_id;

  return v_outstanding;
end $$;

revoke all on function public.set_customer_credit_limit(uuid, numeric) from public;
grant execute on function public.set_customer_credit_limit(uuid, numeric) to authenticated;
