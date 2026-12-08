-- 0104: one place computes a shift's expected cash, and the till can read it while the shift is open.
-- The cash page showed «المتوقع» as ٠٫٠٠ for an open shift, because expected_cash is only written at
-- the moment of closing. A cashier counting the drawer against that number is being misled, so the
-- figure is now available before the count, from the same arithmetic the close uses.

create or replace function public.cash_session_expected(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.cash_sessions%rowtype;
  v_until timestamptz := now();
  v_cash_sales numeric := 0;
  v_cash_layaway numeric := 0;
  v_cash_expenses numeric := 0;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول';
  end if;

  select * into v_session from public.cash_sessions where id = p_session_id;
  if not found then
    raise exception 'الوردية غير موجودة';
  end if;

  if v_session.seller_id <> auth.uid() and not public.is_admin() then
    raise exception 'غير مصرح بعرض هذه الوردية';
  end if;

  -- Cash sales in this shift. A payment stamped with a layaway was collected when the layaway
  -- payment was taken, so it belongs to that earlier shift and not to this one.
  select coalesce(sum(payment.amount), 0)
    into v_cash_sales
  from public.payments payment
  join public.sales sale on sale.id = payment.sale_id
  where sale.seller_id = v_session.seller_id
    and sale.created_at >= v_session.opened_at
    and sale.created_at <= v_until
    and sale.status = 'completed'
    and payment.method = 'cash'
    and payment.layaway_id is null;

  select coalesce(sum(payment.amount), 0)
    into v_cash_layaway
  from public.layaway_payments payment
  where payment.cash_session_id = p_session_id
    and payment.method = 'cash';

  select coalesce(sum(expense.amount), 0)
    into v_cash_expenses
  from public.expenses expense
  where expense.cash_session_id = p_session_id
    and expense.created_at >= v_session.opened_at
    and expense.created_at <= v_until
    and expense.payment_method = 'cash';

  return jsonb_build_object(
    'expected', v_session.opening_cash + v_cash_sales + v_cash_layaway - v_cash_expenses,
    'opening', v_session.opening_cash,
    'cash_sales', v_cash_sales,
    'cash_layaway', v_cash_layaway,
    'cash_expenses', v_cash_expenses,
    'status', v_session.status
  );
end;
$$;

revoke all on function public.cash_session_expected(uuid) from public, anon;
grant execute on function public.cash_session_expected(uuid) to authenticated;

-- close_cash_session now takes its numbers from that function instead of repeating the sums, so the
-- figure the cashier sees before counting and the figure the close writes cannot drift apart.
create or replace function public.close_cash_session(
  p_session_id uuid,
  p_counted_cash numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.cash_sessions%rowtype;
  v_closed_at timestamptz := now();
  v_totals jsonb;
  v_cash_sales numeric := 0;
  v_cash_layaway numeric := 0;
  v_cash_expenses numeric := 0;
  v_expected_cash numeric := 0;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول';
  end if;

  if p_counted_cash is null or p_counted_cash < 0 then
    raise exception 'النقدية الفعلية غير صحيحة';
  end if;

  select *
    into v_session
  from public.cash_sessions
  where id = p_session_id
  for update;

  if not found then
    raise exception 'الوردية غير موجودة';
  end if;

  if v_session.seller_id <> auth.uid() and not public.is_admin() then
    raise exception 'غير مصرح بإغلاق هذه الوردية';
  end if;

  if v_session.status <> 'open' then
    raise exception 'الوردية مغلقة بالفعل';
  end if;

  v_totals := public.cash_session_expected(p_session_id);
  v_expected_cash := (v_totals->>'expected')::numeric;
  v_cash_sales := (v_totals->>'cash_sales')::numeric;
  v_cash_layaway := (v_totals->>'cash_layaway')::numeric;
  v_cash_expenses := (v_totals->>'cash_expenses')::numeric;

  update public.cash_sessions
  set expected_cash = v_expected_cash,
      counted_cash = p_counted_cash,
      variance = p_counted_cash - v_expected_cash,
      status = 'closed',
      closed_at = v_closed_at
  where id = p_session_id;

  insert into public.audit_logs(actor_id, action, entity_type, entity_id, details)
  values (
    auth.uid(),
    'close_cash_session',
    'cash_session',
    p_session_id,
    jsonb_build_object(
      'expected', v_expected_cash,
      'counted', p_counted_cash,
      'cash_sales', v_cash_sales,
      'cash_layaway', v_cash_layaway,
      'cash_expenses', v_cash_expenses,
      'variance', p_counted_cash - v_expected_cash
    )
  );

  return jsonb_build_object(
    'expected', v_expected_cash,
    'counted', p_counted_cash,
    'cash_sales', v_cash_sales,
    'cash_layaway', v_cash_layaway,
    'cash_expenses', v_cash_expenses,
    'variance', p_counted_cash - v_expected_cash
  );
end;
$$;
