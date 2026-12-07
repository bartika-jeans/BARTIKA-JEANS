-- The till takes the next number from the block it holds. One statement, so a double tap or a
-- crash can never hand the same number out twice. Returns null when the block is used up.
create or replace function public.take_device_invoice_number()
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_no bigint;
begin
  update public.invoice_number_blocks b
     set next_no = b.next_no + 1
   where b.id = (
     select id from public.invoice_number_blocks
      where next_no <= to_no
      order by created_at desc, id desc
      limit 1
   )
  returning b.next_no - 1 into v_no;
  return v_no;
end;
$$;

grant execute on function public.take_device_invoice_number() to authenticated;
