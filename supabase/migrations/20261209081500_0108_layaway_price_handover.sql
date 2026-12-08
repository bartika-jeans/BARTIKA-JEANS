-- The layaway's own prices win at handover.
--
-- complete_layaway called create_sale, which prices every line from the catalogue as it stands on
-- the day of handover. A customer who put a deposit down in November and collected in December was
-- charged December's price, and the invoice disagreed with the total the layaway had been paid
-- against. The prices agreed at the deposit are stored on layaway_items; this migration puts the
-- sale back on them and refuses the handover if the corrected sale does not add up to the layaway.

create or replace function public.apply_layaway_prices(p_sale_id uuid, p_layaway_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total numeric := 0;
  v_layaway_total numeric := 0;
  v_discount numeric := 0;
  v_coupon numeric := 0;
begin
  update public.sale_items item
  set unit_price = agreed.unit_price,
      line_total = round(agreed.unit_price * item.quantity, 2)
  from public.layaway_items agreed
  where item.sale_id = p_sale_id
    and agreed.layaway_id = p_layaway_id
    and agreed.variant_id = item.variant_id;

  select coalesce(sum(round(unit_price * quantity, 2)), 0)
    into v_layaway_total
  from public.layaway_items
  where layaway_id = p_layaway_id;

  select coalesce(sum(line_total), 0),
         coalesce(sum(discount_amount), 0)
    into v_total, v_discount
  from public.sale_items
  where sale_id = p_sale_id;

  if v_total <> v_layaway_total then
    raise exception 'أسعار التقسيط مش متطابقة مع الفاتورة: الفاتورة % والتقسيط %', v_total, v_layaway_total;
  end if;

  select coalesce(coupon_discount, 0) into v_coupon from public.sales where id = p_sale_id;

  update public.sales
  set subtotal = v_total,
      total = round(v_total - v_discount - v_coupon, 2)
  where id = p_sale_id;
end;
$$;

revoke all on function public.apply_layaway_prices(uuid, uuid) from public;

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

  -- The customer agreed these prices when the deposit was taken. create_sale prices from today's
  -- catalogue, so the sale is put back on the layaway's own prices here, and the totals are
  -- recomputed from the corrected lines. If the two disagree the handover stops instead of
  -- handing over a sale that does not add up to what the customer already paid towards.
  perform public.apply_layaway_prices(v_sale_id, p_layaway_id);

  update public.layaway_orders
  set status = 'completed', completed_sale_id = v_sale_id
  where id = p_layaway_id;

  return jsonb_build_object(
    'sale_id', v_sale_id,
    'invoice_number', v_sale ->> 'invoice_number',
    'total', (select total::text from public.sales where id = v_sale_id)
  );
end;
$$;

revoke all on function public.complete_layaway(uuid) from public;
grant execute on function public.complete_layaway(uuid) to authenticated;
