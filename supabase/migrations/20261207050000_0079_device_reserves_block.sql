-- A device reserves its block from the CLOUD, through its own credential, so every till in the
-- shop draws from one sequence and two tills can never receive overlapping ranges.
-- The API route authenticates the device token and then calls this function with the service
-- role, so the admin session check that guards the manual path does not apply here.
create or replace function public.reserve_invoice_block_for_device(p_device_code text, p_size integer default 500)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_from bigint;
  v_to bigint;
  v_n bigint;
begin
  if coalesce(trim(p_device_code), '') = '' or length(p_device_code) > 20 then
    raise exception 'كود الجهاز غير صحيح';
  end if;
  if p_size is null or p_size < 1 or p_size > 1000 then
    raise exception 'حجم البلوك يجب أن يكون بين 1 و1000';
  end if;

  v_from := nextval('public.sales_invoice_number_seq');
  v_to := v_from;
  for i in 2..p_size loop
    v_n := nextval('public.sales_invoice_number_seq');
    v_to := v_n;
  end loop;

  insert into public.invoice_number_blocks(device_code, from_no, to_no, next_no)
  values (trim(p_device_code), v_from, v_to, v_from);

  return jsonb_build_object('device_code', trim(p_device_code), 'from_no', v_from, 'to_no', v_to, 'next_no', v_from);
end;
$$;

revoke all on function public.reserve_invoice_block_for_device(text, integer) from public, anon, authenticated;
grant execute on function public.reserve_invoice_block_for_device(text, integer) to service_role;
