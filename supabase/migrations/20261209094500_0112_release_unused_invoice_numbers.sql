-- A device hands back the part of its block it never used, so the next reservation starts as
-- close to the frontier as possible instead of leaving up to a whole block stranded.
--
-- Numbers above what the device actually printed are NOT put back into circulation: the
-- sequence has already passed them, and reissuing a number that might be on a printed receipt
-- is the one thing that must never happen. They stay burned; the block is simply shrunk.
create or replace function public.release_invoice_block_for_device(p_device_code text, p_next_no bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := coalesce(trim(p_device_code), '');
  v_id uuid;
  v_from bigint;
  v_to bigint;
  v_next bigint;
begin
  if v_code = '' or length(v_code) > 20 then
    raise exception 'كود الجهاز غير صحيح';
  end if;

  select id, from_no, to_no, next_no into v_id, v_from, v_to, v_next
    from public.invoice_number_blocks
   where device_code = v_code and next_no <= to_no
   order by created_at desc, id desc
   limit 1;

  if v_id is null then
    return jsonb_build_object('released', 0, 'reason', 'no open block');
  end if;

  -- What the device says it used cannot be beyond what it holds.
  if p_next_no is not null and p_next_no > v_next then
    v_next := least(p_next_no, v_to + 1);
  end if;

  if v_next <= v_from then
    delete from public.invoice_number_blocks where id = v_id;
    return jsonb_build_object('released', v_to - v_from + 1, 'from_no', v_from, 'to_no', v_to);
  end if;

  update public.invoice_number_blocks set to_no = v_next - 1 where id = v_id;
  return jsonb_build_object('released', v_to - v_next + 1, 'from_no', v_from, 'to_no', v_next - 1);
end;
$$;

revoke all on function public.release_invoice_block_for_device(text, bigint) from public, anon, authenticated;
grant execute on function public.release_invoice_block_for_device(text, bigint) to service_role;
