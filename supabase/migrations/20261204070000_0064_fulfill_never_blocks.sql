-- Handover of an order that sold a size with no stock: stock stops at zero instead of refusing.
CREATE OR REPLACE FUNCTION public.fulfill_online_order(p_order_id uuid, p_price_override numeric DEFAULT NULL::numeric, p_discount_amount numeric DEFAULT 0, p_discount_percent numeric DEFAULT 0, p_collect_amount numeric DEFAULT 0, p_collect_method text DEFAULT 'cash'::text, p_collect_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.online_orders%rowtype;
  v_item record;
  v_customer uuid;
  v_sale_id uuid;
  v_sale_item_id uuid;
  v_invoice bigint;
  v_base numeric(12,2);
  v_discount numeric(12,2);
  v_total numeric(12,2);
  v_paid numeric(12,2);
  v_due numeric(12,2);
  v_collect numeric(12,2);
  v_line_share numeric(12,2);
  v_line_discount numeric(12,2);
  v_unit numeric(12,2);
  v_pay record;
  v_storage boolean;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'إتمام التسليم متاح للأدمن فقط';
  end if;

  select * into v_order from public.online_orders where id = p_order_id for update;
  if not found then raise exception 'الطلب غير موجود'; end if;
  if v_order.status = 'fulfilled' then
    select id, invoice_number into v_sale_id, v_invoice from public.sales where source_online_order_id = p_order_id;
    return jsonb_build_object('id', p_order_id, 'sale_id', v_sale_id, 'invoice_number', v_invoice, 'duplicate', true);
  end if;
  if v_order.status <> 'confirmed' then raise exception 'يجب تأكيد الطلب قبل تسليمه'; end if;

  v_base := round(coalesce(nullif(p_price_override, 0), v_order.subtotal), 2);
  if v_base < 0 then raise exception 'سعر البيع غير صحيح'; end if;
  if coalesce(p_discount_amount, 0) < 0 or coalesce(p_discount_percent, 0) < 0 or coalesce(p_discount_percent, 0) > 100 then
    raise exception 'قيمة الخصم غير صحيحة';
  end if;

  v_discount := round(coalesce(p_discount_amount, 0) + v_base * coalesce(p_discount_percent, 0) / 100, 2);
  if v_discount > v_base then raise exception 'الخصم أكبر من سعر البيع'; end if;

  v_total := round(v_base - v_discount + coalesce(v_order.shipping_amount, 0), 2);

  select coalesce(sum(amount), 0) into v_paid from public.online_order_payments where order_id = p_order_id;
  v_collect := round(greatest(coalesce(p_collect_amount, 0), 0), 2);
  if v_collect > 0 and p_collect_method not in ('cash', 'instapay', 'visa') then
    raise exception 'طريقة التحصيل غير صحيحة';
  end if;

  if v_paid + v_collect > v_total + 0.009 then
    raise exception 'المبلغ المحصل أكبر من إجمالي الطلب بعد الخصم؛ رد الفرق أولًا';
  end if;
  v_due := round(v_total - v_paid - v_collect, 2);

  insert into public.customers(name, phone)
  values (v_order.customer_name, v_order.customer_phone)
  on conflict(phone) do update set name = excluded.name
  returning id into v_customer;

  if v_collect > 0 then
    insert into public.online_order_payments(order_id, amount, payment_method, reference, idempotency_key, created_by)
    values (p_order_id, v_collect, p_collect_method::public.payment_method, nullif(trim(coalesce(p_collect_reference, '')), ''), gen_random_uuid(), auth.uid());
  end if;

  insert into public.sales(
    idempotency_key, seller_id, customer_id, source_online_order_id,
    subtotal, shipping_amount, discount_percent, discount_amount, total, paid, due, status
  )
  values (
    v_order.id, auth.uid(), v_customer, p_order_id,
    v_base, coalesce(v_order.shipping_amount, 0), coalesce(p_discount_percent, 0), v_discount,
    v_total, v_paid + v_collect, v_due, 'completed'
  )
  on conflict(source_online_order_id) where source_online_order_id is not null do nothing
  returning id, invoice_number into v_sale_id, v_invoice;

  if v_sale_id is null then
    select id, invoice_number into v_sale_id, v_invoice from public.sales where source_online_order_id = p_order_id;
    if v_sale_id is null then raise exception 'تعذر ربط الطلب بفاتورة المبيعات'; end if;
    return jsonb_build_object('id', p_order_id, 'sale_id', v_sale_id, 'invoice_number', v_invoice, 'duplicate', true);
  end if;

  for v_item in
    select * from public.online_order_items where order_id = p_order_id order by variant_id, id
  loop
    v_line_share := case when v_order.subtotal > 0
      then round(v_base * (v_item.line_total / v_order.subtotal), 2)
      else v_item.line_total end;
    v_line_discount := case when v_base > 0
      then round(v_discount * (v_line_share / v_base), 2)
      else 0 end;
    v_unit := case when v_item.quantity > 0 then round(v_line_share / v_item.quantity, 2) else v_item.unit_price end;

    insert into public.sale_items(
      sale_id, variant_id, product_name_snapshot, barcode_snapshot,
      quantity, unit_price, line_total, discount_amount
    )
    values (
      v_sale_id, v_item.variant_id, v_item.product_name_snapshot,
      coalesce(v_item.barcode_snapshot, ''), v_item.quantity,
      v_unit, v_line_share, v_line_discount
    )
    returning id into v_sale_item_id;

    if v_item.unit_cost_snapshot is not null then
      insert into public.sale_item_costs(sale_item_id, unit_cost_snapshot)
      values (v_sale_item_id, v_item.unit_cost_snapshot);
    end if;

    select (availability = 'storage') into v_storage from public.product_variants where id = v_item.variant_id;
    v_storage := coalesce(v_storage, false);

    if v_storage then
      update public.inventory
      set quantity = greatest(0, quantity - v_item.quantity),
          reserved_quantity = greatest(0, reserved_quantity - v_item.quantity),
          updated_at = now()
      where variant_id = v_item.variant_id;
    else
      -- A line sold while the size had no stock must not block the handover: stock stops at zero
      -- and the order keeps its out_of_stock flag so the admin sees it.
      update public.inventory
      set quantity = greatest(0, quantity - v_item.quantity),
          reserved_quantity = greatest(0, reserved_quantity - v_item.quantity),
          updated_at = now()
      where variant_id = v_item.variant_id;
    end if;

    insert into public.stock_movements(variant_id, movement_type, quantity_delta, reason, reference_id, actor_id)
    values (v_item.variant_id, 'sale', -v_item.quantity,
      'طلب متجر إلكتروني #' || v_order.order_number || ' / فاتورة ' || v_invoice, v_sale_id, auth.uid());
  end loop;

  for v_pay in select * from public.online_order_payments where order_id = p_order_id
  loop
    insert into public.payments(sale_id, method, amount, reference, cash_session_id)
    values (v_sale_id, v_pay.payment_method, v_pay.amount, v_pay.reference, v_pay.cash_session_id);
  end loop;

  update public.online_orders
  set status = 'fulfilled', paid = v_paid + v_collect, due = v_due,
      payment_status = case when v_due <= 0.009 then 'paid' else 'partial' end,
      updated_at = now()
  where id = p_order_id;

  insert into public.audit_logs(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'fulfill_online_order', 'online_order', p_order_id,
    jsonb_build_object('order_number', v_order.order_number, 'sale_id', v_sale_id, 'invoice_number', v_invoice,
      'base', v_base, 'discount_amount', v_discount, 'discount_percent', p_discount_percent,
      'shipping', v_order.shipping_amount, 'total', v_total, 'paid', v_paid + v_collect, 'due', v_due));

  return jsonb_build_object('id', p_order_id, 'order_number', v_order.order_number, 'status', 'fulfilled',
    'sale_id', v_sale_id, 'invoice_number', v_invoice, 'total', v_total, 'due', v_due, 'duplicate', false);
end;
$function$;

