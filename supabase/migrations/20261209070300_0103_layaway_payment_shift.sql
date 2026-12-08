-- 0103: a layaway deposit or payment taken with no shift open opens one and is stamped with it.
-- Until now the payment was recorded with a null cash_session_id, so money collected at the counter
-- belonged to no shift and a shift close would not count it. ensure_open_cash_session is the helper
-- the sale trigger already uses, so the drawer behaves the same whichever door the money came through.



create or replace function public.create_layaway(
  p_customer_id uuid,
  p_due_date date,
  p_items jsonb,
  p_deposit numeric,
  p_notes text default null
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
    -- The deposit is money in the drawer today, so it belongs to a shift today: open one when the
    -- cashier has none, the way a sale does, instead of recording money outside every shift.
    v_session := public.ensure_open_cash_session(v_user);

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
  p_reference text default null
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

  -- Same rule as the deposit: a payment taken with no shift open opens one and is stamped with it.
  v_session := public.ensure_open_cash_session(v_user);

  insert into public.layaway_payments(layaway_id, amount, method, reference, created_by, cash_session_id)
  values (p_layaway_id, p_amount, p_method, nullif(trim(coalesce(p_reference, '')), ''), v_user, v_session);

  return jsonb_build_object('cash_session_id', v_session);
end;
$$;

-- Cancelling a layaway returns the held pieces to the shelf. The deposit is the shop's decision, so
-- the money is left where it was recorded and the cancel only undoes the hold.

revoke all on function public.create_layaway(uuid, date, jsonb, numeric, text) from public;
revoke all on function public.add_layaway_payment(uuid, numeric, public.payment_method, text) from public;
grant execute on function public.create_layaway(uuid, date, jsonb, numeric, text) to authenticated;
grant execute on function public.add_layaway_payment(uuid, numeric, public.payment_method, text) to authenticated;
