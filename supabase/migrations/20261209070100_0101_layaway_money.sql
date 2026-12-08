-- Layaway money meets the drawer.
--
-- A deposit is cash in the drawer on the day it is taken, so the shift that took it must count it.
-- The handover later must not count that money a second time, because by then it is already in an
-- earlier shift's expected cash. Two links make that possible without guessing by date:
--   layaway_payments.cash_session_id - the shift that took the money;
--   payments.layaway_id              - a sale payment that was collected earlier, on a layaway.
-- close_cash_session adds the first and ignores the second.

alter table public.layaway_payments
  add column if not exists cash_session_id uuid references public.cash_sessions(id) on delete set null;

create index if not exists layaway_payments_session_idx on public.layaway_payments(cash_session_id);

alter table public.payments
  add column if not exists layaway_id uuid references public.layaway_orders(id) on delete set null;

create index if not exists payments_layaway_idx on public.payments(layaway_id);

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

  -- Cash sales in this shift. A payment stamped with a layaway was collected when the layaway
  -- payment was taken, so it belongs to that earlier shift and not to this one.
  select coalesce(sum(payment.amount), 0)
    into v_cash_sales
  from public.payments payment
  join public.sales sale on sale.id = payment.sale_id
  where sale.seller_id = v_session.seller_id
    and sale.created_at >= v_session.opened_at
    and sale.created_at <= v_closed_at
    and sale.status = 'completed'
    and payment.method = 'cash'
    and payment.layaway_id is null;

  -- Layaway deposits and instalments taken in this shift.
  select coalesce(sum(payment.amount), 0)
    into v_cash_layaway
  from public.layaway_payments payment
  where payment.cash_session_id = p_session_id
    and payment.method = 'cash';

  -- Only expenses explicitly assigned to this till affect its closing balance.
  select coalesce(sum(expense.amount), 0)
    into v_cash_expenses
  from public.expenses expense
  where expense.cash_session_id = p_session_id
    and expense.created_at >= v_session.opened_at
    and expense.created_at <= v_closed_at
    and expense.payment_method = 'cash';

  v_expected_cash := v_session.opening_cash + v_cash_sales + v_cash_layaway - v_cash_expenses;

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

-- Handing over a paid-off layaway: a real sale through create_sale, with the money that was already
-- collected marked on its payment rows so no shift counts it again.
create or replace function public.complete_layaway(p_layaway_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_order public.layaway_orders%rowtype;
  v_paid numeric := 0;
  v_items jsonb;
  v_payments jsonb;
  v_sale jsonb;
  v_sale_id uuid;
  v_phone text;
  v_item record;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول';
  end if;

  select * into v_order from public.layaway_orders where id = p_layaway_id for update;
  if not found then
    raise exception 'طلب التقسيط غير موجود';
  end if;
  if v_order.status <> 'open' then
    raise exception 'الطلب مقفول، مش بيتسلم';
  end if;

  select coalesce(sum(amount), 0) into v_paid
  from public.layaway_payments where layaway_id = p_layaway_id;
  if v_paid < v_order.total_amount then
    raise exception 'الطلب لسه عليه باقي، مينفعش يتسلم';
  end if;

  select jsonb_agg(jsonb_build_object('variant_id', variant_id, 'quantity', quantity))
    into v_items
  from public.layaway_items where layaway_id = p_layaway_id;
  if v_items is null then
    raise exception 'مفيش قطع في الطلب';
  end if;

  select jsonb_agg(jsonb_build_object(
           'method', method,
           'amount', amount,
           'reference', coalesce(nullif(trim(reference), ''), 'دفعة تقسيط')
         ))
    into v_payments
  from public.layaway_payments where layaway_id = p_layaway_id;

  select phone into v_phone from public.customers where id = v_order.customer_id;

  -- The pieces were taken off the shelf when the layaway was opened. Give them back before the sale
  -- takes them again, otherwise the same pair leaves the shelf twice and the count never recovers.
  for v_item in select variant_id, quantity from public.layaway_items where layaway_id = p_layaway_id
  loop
    update public.inventory
    set quantity = quantity + v_item.quantity, updated_at = now()
    where variant_id = v_item.variant_id;

    insert into public.stock_movements(variant_id, movement_type, quantity_delta, reason, reference_id, actor_id)
    values (v_item.variant_id, 'layaway_release', v_item.quantity, 'تسليم تقسيط', p_layaway_id, v_user);
  end loop;

  v_sale := public.create_sale(gen_random_uuid(), v_items, v_payments, 0, v_phone);
  v_sale_id := (v_sale ->> 'id')::uuid;

  update public.payments set layaway_id = p_layaway_id where sale_id = v_sale_id;

  update public.layaway_orders
  set status = 'completed', completed_sale_id = v_sale_id
  where id = p_layaway_id;

  return jsonb_build_object(
    'sale_id', v_sale_id,
    'invoice_number', v_sale ->> 'invoice_number',
    'total', v_sale ->> 'total'
  );
end;
$$;

revoke all on function public.complete_layaway(uuid) from public;
grant execute on function public.complete_layaway(uuid) to authenticated;

-- Opening a layaway: the order, its pieces, the stock hold and the deposit in one transaction, so a
-- failure halfway cannot leave pieces promised without stock held, or a deposit with no order.
-- The pieces leave the shelf now (a real stock movement) and come back if the layaway is cancelled.
create or replace function public.create_layaway(
  p_customer_id uuid,
  p_due_date date,
  p_notes text,
  p_items jsonb,
  p_deposit numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_order_id uuid;
  v_session uuid;
  v_item jsonb;
  v_variant uuid;
  v_qty integer;
  v_price numeric;
  v_total numeric := 0;
  v_deposit numeric := coalesce(p_deposit, 0);
begin
  if v_user is null then
    raise exception 'يجب تسجيل الدخول';
  end if;
  if not public.is_admin() then
    raise exception 'فتح طلب تقسيط للأدمن فقط';
  end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'أضف قطعة واحدة على الأقل';
  end if;
  if v_deposit < 0 then
    raise exception 'العربون ميقدرش يكون بالسالب';
  end if;

  -- Price the pieces from the shelf, not from the screen.
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_variant := (v_item ->> 'variant_id')::uuid;
    v_qty := coalesce((v_item ->> 'quantity')::integer, 0);
    if v_qty <= 0 then
      raise exception 'كمية غير صحيحة';
    end if;
    select product.sale_price into v_price
    from public.product_variants variant
    join public.products product on product.id = variant.product_id
    where variant.id = v_variant and product.is_active = true;
    if v_price is null then
      raise exception 'القطعة غير موجودة أو غير مفعلة';
    end if;
    v_total := v_total + v_price * v_qty;
  end loop;

  if v_deposit > v_total then
    raise exception 'العربون أكبر من إجمالي الطلب';
  end if;

  insert into public.layaway_orders(customer_id, total_amount, deposit_amount, due_date, notes, created_by)
  values (p_customer_id, v_total, v_deposit, p_due_date, nullif(trim(coalesce(p_notes, '')), ''), v_user)
  returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_variant := (v_item ->> 'variant_id')::uuid;
    v_qty := (v_item ->> 'quantity')::integer;
    select product.sale_price into v_price
    from public.product_variants variant
    join public.products product on product.id = variant.product_id
    where variant.id = v_variant;

    insert into public.layaway_items(layaway_id, variant_id, quantity, unit_price)
    values (v_order_id, v_variant, v_qty, v_price)
    on conflict (layaway_id, variant_id) do update
      set quantity = public.layaway_items.quantity + excluded.quantity;

    -- The hold is a real movement: the piece is off the shelf while it waits for its owner.
    update public.inventory
    set quantity = quantity - v_qty, updated_at = now()
    where variant_id = v_variant and quantity >= v_qty;
    if not found then
      raise exception 'المخزون مش كافي لقطعة من الطلب';
    end if;

    insert into public.stock_movements(variant_id, movement_type, quantity_delta, reason, reference_id, actor_id)
    values (v_variant, 'layaway_hold', -v_qty, 'حجز تقسيط', v_order_id, v_user);
  end loop;

  if v_deposit > 0 then
    select id into v_session
    from public.cash_sessions
    where seller_id = v_user and status = 'open'
    order by opened_at desc
    limit 1;

    insert into public.layaway_payments(layaway_id, amount, method, reference, created_by, cash_session_id)
    values (v_order_id, v_deposit, 'cash', 'عربون', v_user, v_session);
  end if;

  return jsonb_build_object('id', v_order_id, 'total', v_total, 'deposit', v_deposit);
end;
$$;

-- A payment on an open layaway, stamped with the shift that took it.
create or replace function public.add_layaway_payment(
  p_layaway_id uuid,
  p_amount numeric,
  p_method public.payment_method,
  p_reference text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_session uuid;
begin
  if v_user is null then
    raise exception 'يجب تسجيل الدخول';
  end if;
  if not public.is_admin() then
    raise exception 'تسجيل دفعة تقسيط للأدمن فقط';
  end if;

  select id into v_session
  from public.cash_sessions
  where seller_id = v_user and status = 'open'
  order by opened_at desc
  limit 1;

  insert into public.layaway_payments(layaway_id, amount, method, reference, created_by, cash_session_id)
  values (p_layaway_id, p_amount, p_method, nullif(trim(coalesce(p_reference, '')), ''), v_user, v_session);

  return jsonb_build_object('cash_session_id', v_session);
end;
$$;

-- Cancelling a layaway returns the held pieces to the shelf. The deposit is the shop's decision, so
-- the money is left where it was recorded and the cancel only undoes the hold.
create or replace function public.cancel_layaway(p_layaway_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_order public.layaway_orders%rowtype;
  v_item record;
begin
  if v_user is null then
    raise exception 'يجب تسجيل الدخول';
  end if;
  if not public.is_admin() then
    raise exception 'إلغاء طلب تقسيط للأدمن فقط';
  end if;

  select * into v_order from public.layaway_orders where id = p_layaway_id for update;
  if not found then
    raise exception 'طلب التقسيط غير موجود';
  end if;
  if v_order.status <> 'open' then
    raise exception 'الطلب مقفول، مش بيتلغي';
  end if;

  for v_item in select variant_id, quantity from public.layaway_items where layaway_id = p_layaway_id
  loop
    update public.inventory
    set quantity = quantity + v_item.quantity, updated_at = now()
    where variant_id = v_item.variant_id;

    insert into public.stock_movements(variant_id, movement_type, quantity_delta, reason, reference_id, actor_id)
    values (v_item.variant_id, 'layaway_release', v_item.quantity,
            coalesce(nullif(trim(p_reason), ''), 'إلغاء حجز تقسيط'), p_layaway_id, v_user);
  end loop;

  update public.layaway_orders set status = 'cancelled' where id = p_layaway_id;

  return jsonb_build_object('id', p_layaway_id, 'status', 'cancelled');
end;
$$;

revoke all on function public.create_layaway(uuid, date, text, jsonb, numeric) from public;
revoke all on function public.add_layaway_payment(uuid, numeric, public.payment_method, text) from public;
revoke all on function public.cancel_layaway(uuid, text) from public;
grant execute on function public.create_layaway(uuid, date, text, jsonb, numeric) to authenticated;
grant execute on function public.add_layaway_payment(uuid, numeric, public.payment_method, text) to authenticated;
grant execute on function public.cancel_layaway(uuid, text) to authenticated;
