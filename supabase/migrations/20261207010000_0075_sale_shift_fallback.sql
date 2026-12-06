-- A sale rung up on the device carries the id of the shift (cash session) the device
-- opened for it. That shift lives in the device's own database and only reaches the
-- cloud when its row syncs, so the cloud could not match the id and refused the sale
-- with "تعذر فتح وردية نقدية لهذا المستخدم". The sale now falls back to the seller's
-- open cloud shift, and opens one only when the seller has none. A sale whose shift
-- is already present in the cloud behaves exactly as before.
create or replace function public.attach_sale_to_open_cash_session()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session_id uuid;
begin
  if new.cash_session_id is not null then
    select id into v_session_id
    from public.cash_sessions
    where id = new.cash_session_id
      and seller_id = new.seller_id
      and status = 'open'
    for update;
  end if;

  if v_session_id is null then
    select id into v_session_id
    from public.cash_sessions
    where seller_id = new.seller_id and status = 'open'
    for update;
  end if;

  if v_session_id is null then
    v_session_id := public.ensure_open_cash_session(new.seller_id);
  end if;

  if v_session_id is null then
    raise exception 'تعذر فتح وردية نقدية لهذا المستخدم';
  end if;

  new.cash_session_id := v_session_id;
  return new;
end;
$$;

revoke all on function public.attach_sale_to_open_cash_session() from public, anon, authenticated;
