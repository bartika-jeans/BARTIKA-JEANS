-- An invoice can be cancelled: it keeps its number and its place in the ledger, and everything the
-- sale did is reversed. Deleting was never the answer — the number would come back around and the
-- audit trail would vanish, which is the opposite of what a shop needs at closing time.
--
-- void_sale (0004) only put stock back and flipped the status. It left the money, the store credit,
-- the loyalty points and the coupon count exactly where the sale put them, so a cancelled invoice
-- still sat in the customer's balance and still cost the coupon a use. This is one function that
-- reverses every effect create_sale can have, and records the cancellation itself: who, when, why,
-- and what was reversed.

create table if not exists public.sale_cancellations (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null unique references public.sales(id) on delete cascade,
  invoice_number bigint not null,
  reason text not null,
  cancelled_by uuid references public.profiles(id),
  cancelled_at timestamptz not null default now(),
  crossed_closed_day boolean not null default false,
  cash_session_id uuid references public.cash_sessions(id),
  refund_amount numeric(12,2) not null default 0,
  refund_method public.payment_method,
  reversed jsonb not null default '{}'::jsonb
);

create index if not exists sale_cancellations_at_idx
  on public.sale_cancellations (cancelled_at desc);

alter table public.sale_cancellations enable row level security;
grant select on public.sale_cancellations to authenticated;
grant all on public.sale_cancellations to service_role;
drop policy if exists sale_cancellations_read on public.sale_cancellations;
create policy sale_cancellations_read on public.sale_cancellations
  for select to authenticated using (public.is_admin());
-- On a counter database service_role does not bypass RLS the way a hosted project's does, so the
-- policy says it explicitly.
drop policy if exists sale_cancellations_service on public.sale_cancellations;
create policy sale_cancellations_service on public.sale_cancellations
  for all to service_role using (true) with check (true);

create or replace function public.cancel_sale(
  p_sale_id uuid,
  p_reason text,
  p_refund_method public.payment_method default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_sale public.sales%rowtype;
  v_user uuid := auth.uid();
  v_line record;
  v_session public.cash_sessions%rowtype;
  v_crossed boolean := false;
  v_refund numeric(12,2) := 0;
  v_stock integer := 0;
  v_credit numeric(12,2) := 0;
  v_points_earned integer := 0;
  v_points_spent integer := 0;
  v_coupon_freed boolean := false;
  v_open_session uuid;
  v_summary jsonb;
begin
  if v_user is null then
    raise exception 'يجب تسجيل الدخول';
  end if;
  if not public.is_admin() then
    raise exception 'إلغاء الفاتورة للأدمن فقط';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 4 then
    raise exception 'اكتب سبب إلغاء الفاتورة';
  end if;

  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then
    raise exception 'الفاتورة غير موجودة';
  end if;
  if v_sale.status = 'void' then
    raise exception 'الفاتورة رقم % ملغاة بالفعل', v_sale.invoice_number;
  end if;

  -- A returned or exchanged piece has already moved stock and money in its own way; cancelling on
  -- top of it would reverse the same piece twice.
  if exists (
    select 1 from public.exchanges
    where original_sale_id = p_sale_id and status = 'completed'
  ) then
    raise exception 'على الفاتورة رقم % عمليات استبدال أو مرتجع؛ لا يمكن إلغاؤها', v_sale.invoice_number;
  end if;
  -- These two own their own reversal: a layaway handover is undone from the layaway, and an online
  -- order is undone from the order.
  if exists (select 1 from public.layaway_orders where completed_sale_id = p_sale_id) then
    raise exception 'الفاتورة رقم % ناتجة عن تسليم تقسيط؛ ألغِ التقسيط من شاشته', v_sale.invoice_number;
  end if;
  if v_sale.source_online_order_id is not null then
    raise exception 'الفاتورة رقم % ناتجة عن طلب متجر؛ ألغِ الطلب نفسه', v_sale.invoice_number;
  end if;

  -- The shift the sale was rung on. A closed shift keeps its own numbers: the cancellation is
  -- recorded as crossing a closed day instead of quietly rewriting yesterday's drawer.
  if v_sale.cash_session_id is not null then
    select * into v_session from public.cash_sessions where id = v_sale.cash_session_id;
    if found then
      v_crossed := v_session.status <> 'open';
    end if;
  end if;

  v_refund := coalesce(v_sale.paid, 0);
  if v_refund > 0 and p_refund_method is null then
    raise exception 'حدد طريقة رد المبلغ المدفوع (%)', v_refund;
  end if;
  if v_refund = 0 and p_refund_method is not null then
    raise exception 'لا يوجد مبلغ مدفوع على هذه الفاتورة لرده';
  end if;

  if v_refund > 0 and p_refund_method = 'cash' then
    select id into v_open_session
    from public.cash_sessions
    where seller_id = v_user and status = 'open'
    for update;
    if v_open_session is null then
      raise exception 'افتح وردية نقدية قبل رد المبلغ نقدًا';
    end if;
    if v_crossed then
      -- Yesterday's drawer is closed and frozen. The cash that leaves today belongs in today's
      -- drawer, so it is booked there as an expense instead of changing a closed shift.
      insert into public.expenses(category, description, amount, payment_method, created_by, cash_session_id)
      values (
        'استرداد',
        'رد مبلغ إلغاء فاتورة ' || v_sale.invoice_number || ': ' || trim(p_reason),
        v_refund,
        'cash',
        v_user,
        v_open_session
      );
    end if;
  end if;

  -- A refund paid as store credit is money the shop now owes the customer, so it needs a customer
  -- to sit on and it goes through the same ledger the till spends from.
  if v_refund > 0 and p_refund_method = 'store_credit' then
    if v_sale.customer_id is null then
      raise exception 'الفاتورة بدون عميل؛ لا يمكن رد المبلغ رصيدًا';
    end if;
    insert into public.store_credit_entries(customer_id, amount, kind, sale_id, note, created_by)
    values (
      v_sale.customer_id,
      v_refund,
      'return_credit',
      p_sale_id,
      'رد مبلغ إلغاء فاتورة ' || v_sale.invoice_number,
      v_user
    );
  end if;

  for v_line in select variant_id, quantity from public.sale_items where sale_id = p_sale_id loop
    update public.inventory
       set quantity = quantity + v_line.quantity, updated_at = now()
     where variant_id = v_line.variant_id;
    if not found then
      raise exception 'سجل المخزون ناقص لأحد المقاسات؛ لا يمكن الإلغاء';
    end if;
    insert into public.stock_movements(variant_id, movement_type, quantity_delta, reason, reference_id, actor_id)
    values (
      v_line.variant_id,
      'adjustment',
      v_line.quantity,
      'إلغاء فاتورة ' || v_sale.invoice_number || ': ' || trim(p_reason),
      p_sale_id,
      v_user
    );
    v_stock := v_stock + v_line.quantity;
  end loop;

  -- Store credit the customer spent on this invoice goes back on their balance.
  select coalesce(sum(amount), 0) into v_credit
  from public.store_credit_entries
  where sale_id = p_sale_id and kind = 'redeem';
  if v_credit <> 0 then
    insert into public.store_credit_entries(customer_id, amount, kind, sale_id, note, created_by)
    values (
      v_sale.customer_id,
      -v_credit,
      'adjust',
      p_sale_id,
      'إرجاع رصيد بعد إلغاء فاتورة ' || v_sale.invoice_number,
      v_user
    );
  end if;

  -- Loyalty: points earned on the invoice come back off, points spent on it go back on.
  select
    coalesce(sum(points) filter (where kind = 'earn'), 0),
    coalesce(sum(points) filter (where kind = 'redeem'), 0)
  into v_points_earned, v_points_spent
  from public.loyalty_entries
  where sale_id = p_sale_id;

  if v_points_earned <> 0 then
    insert into public.loyalty_entries(customer_id, points, kind, sale_id, note, created_by)
    values (
      v_sale.customer_id,
      -v_points_earned,
      'adjust',
      p_sale_id,
      'سحب نقاط بعد إلغاء فاتورة ' || v_sale.invoice_number,
      v_user
    );
  end if;
  if v_points_spent <> 0 then
    insert into public.loyalty_entries(customer_id, points, kind, sale_id, note, created_by)
    values (
      v_sale.customer_id,
      -v_points_spent,
      'adjust',
      p_sale_id,
      'إرجاع نقاط استُخدمت في فاتورة ' || v_sale.invoice_number || ' بعد إلغائها',
      v_user
    );
  end if;

  -- A single-use coupon is usable again once the invoice that spent it is gone.
  if v_sale.coupon_code is not null then
    update public.coupons set used_count = greatest(0, used_count - 1) where code = v_sale.coupon_code;
    v_coupon_freed := true;
  end if;

  update public.sales set status = 'void' where id = p_sale_id;

  v_summary := jsonb_build_object(
    'stock_returned', v_stock,
    'credit_restored', -v_credit,
    'points_withdrawn', v_points_earned,
    'points_returned', -v_points_spent,
    'coupon_freed', v_coupon_freed,
    'refund_amount', v_refund,
    'refund_method', p_refund_method,
    'crossed_closed_day', v_crossed
  );

  insert into public.sale_cancellations(
    sale_id, invoice_number, reason, cancelled_by, crossed_closed_day,
    cash_session_id, refund_amount, refund_method, reversed
  )
  values (
    p_sale_id, v_sale.invoice_number, trim(p_reason), v_user, v_crossed,
    v_sale.cash_session_id, v_refund, p_refund_method, v_summary
  );

  insert into public.audit_logs(actor_id, action, entity_type, entity_id, details)
  values (
    v_user,
    'cancel_sale',
    'sale',
    p_sale_id,
    jsonb_build_object(
      'invoice_number', v_sale.invoice_number,
      'reason', trim(p_reason),
      'refund_amount', v_refund,
      'refund_method', p_refund_method,
      'crossed_closed_day', v_crossed,
      'stock_returned', v_stock
    )
  );

  return jsonb_build_object('ok', true, 'invoice_number', v_sale.invoice_number) || v_summary;
end;
$function$;

revoke all on function public.cancel_sale(uuid, text, public.payment_method) from public;
grant execute on function public.cancel_sale(uuid, text, public.payment_method) to authenticated;
grant execute on function public.cancel_sale(uuid, text, public.payment_method) to service_role;

-- void_sale is superseded: it put stock back and changed the status, but left the money, the
-- credit, the points and the coupon untouched. It is no longer callable, so the incomplete
-- reversal cannot be reached by accident; cancel_sale is the one behaviour.
revoke all on function public.void_sale(uuid, text) from public;
revoke all on function public.void_sale(uuid, text) from authenticated;
