-- The shift stays open until the admin closes it.
-- Before: any sale without an open cash session was refused with
--   'يجب فتح وردية نقدية قبل إصدار فاتورة البيع'.
-- Now: the sale opens the shift automatically, carrying the previous close's counted cash
-- (or 0 when there is none), and only an explicit close ends the shift. Nothing is dropped.

-- One open shift per seller, enforced by the database instead of by convention.
create unique index if not exists cash_sessions_one_open_per_seller
  on public.cash_sessions (seller_id)
  where status = 'open';

-- Returns the seller's open shift, opening one when needed.
create or replace function public.ensure_open_cash_session(p_seller uuid default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seller uuid := coalesce(p_seller, auth.uid());
  v_session uuid;
  v_carry numeric;
begin
  if v_seller is null then
    raise exception 'يجب تسجيل الدخول';
  end if;

  select id into v_session
  from public.cash_sessions
  where seller_id = v_seller and status = 'open'
  order by opened_at desc
  limit 1;

  if v_session is not null then
    return v_session;
  end if;

  -- Opening cash of a new shift = what was counted at the last close of this seller.
  select coalesce(counted_cash, expected_cash, 0) into v_carry
  from public.cash_sessions
  where seller_id = v_seller and status = 'closed'
  order by closed_at desc nulls last
  limit 1;

  insert into public.cash_sessions (seller_id, opening_cash)
  values (v_seller, coalesce(v_carry, 0))
  returning id into v_session;

  return v_session;
end;
$$;

revoke all on function public.ensure_open_cash_session(uuid) from public, anon;
grant execute on function public.ensure_open_cash_session(uuid) to authenticated;

-- The sale trigger no longer refuses a sale: it attaches the open shift, opening one if needed.
create or replace function public.attach_sale_to_open_cash_session()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session_id uuid;
begin
  if new.cash_session_id is null then
    select id into v_session_id
    from public.cash_sessions
    where seller_id = new.seller_id and status = 'open'
    for update;

    if v_session_id is null then
      v_session_id := public.ensure_open_cash_session(new.seller_id);
    end if;
  else
    select id into v_session_id
    from public.cash_sessions
    where id = new.cash_session_id
      and seller_id = new.seller_id
      and status = 'open'
    for update;
  end if;

  if v_session_id is null then
    raise exception 'تعذر فتح وردية نقدية لهذا المستخدم';
  end if;

  new.cash_session_id := v_session_id;
  return new;
end;
$$;

revoke all on function public.attach_sale_to_open_cash_session() from public, anon, authenticated;
