-- The customer's invoice copy must show the model's own code (product SKU), not the long
-- generated barcode. The public RPC now returns a 'code' for every line, on the order items
-- and on the sale items (the sale keeps the price, the order keeps the size and colour).
create or replace function public.get_public_order_invoice(p_order_number integer, p_key uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_order public.online_orders%rowtype;
  v_sale public.sales%rowtype;
  v_items jsonb;
  v_payments jsonb;
  v_sale_items jsonb;
begin
  if p_key is null or p_order_number is null then
    return null;
  end if;

  select * into v_order
  from public.online_orders
  where order_number = p_order_number and idempotency_key = p_key;

  if v_order.id is null then
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'name', i.product_name_snapshot,
      'code', coalesce(nullif(trim(p.sku), ''), nullif(trim(v.barcode), ''), nullif(trim(i.barcode_snapshot), '')),
      'size', i.size_snapshot,
      'color', i.color_snapshot,
      'quantity', i.quantity,
      'unit_price', i.unit_price,
      'line_total', i.line_total
    ) order by i.id), '[]'::jsonb)
  into v_items
  from public.online_order_items i
  left join public.product_variants v on v.id = i.variant_id
  left join public.products p on p.id = v.product_id
  where i.order_id = v_order.id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'method', p.payment_method,
      'amount', p.amount,
      'at', p.created_at
    ) order by p.created_at), '[]'::jsonb)
  into v_payments
  from public.online_order_payments p
  where p.order_id = v_order.id;

  select * into v_sale
  from public.sales s
  where s.source_online_order_id = v_order.id
  order by s.created_at desc
  limit 1;

  if v_sale.id is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
        'name', si.product_name_snapshot,
        'code', coalesce(nullif(trim(p.sku), ''), nullif(trim(v.barcode), ''), nullif(trim(si.barcode_snapshot), '')),
        'quantity', si.quantity,
        'unit_price', si.unit_price,
        'line_total', si.line_total,
        'discount', si.discount_amount
      ) order by si.id), '[]'::jsonb)
    into v_sale_items
    from public.sale_items si
    left join public.product_variants v on v.id = si.variant_id
    left join public.products p on p.id = v.product_id
    where si.sale_id = v_sale.id;
  end if;

  return jsonb_build_object(
    'order_number', v_order.order_number,
    'customer_name', v_order.customer_name,
    'customer_phone', v_order.customer_phone,
    'status', v_order.status,
    'created_at', v_order.created_at,
    'delivery_method', v_order.delivery_method,
    'subtotal', v_order.subtotal,
    'shipping', v_order.shipping_amount,
    'total', v_order.total,
    'paid', v_order.paid,
    'due', v_order.due,
    'items', v_items,
    'payments', v_payments,
    'invoice', case when v_sale.id is null then null else jsonb_build_object(
      'number', v_sale.invoice_number,
      'subtotal', v_sale.subtotal,
      'discount', v_sale.discount_amount,
      'shipping', v_sale.shipping_amount,
      'total', v_sale.total,
      'paid', v_sale.paid,
      'due', v_sale.due,
      'issued_at', v_sale.created_at,
      'items', coalesce(v_sale_items, '[]'::jsonb)
    ) end
  );
end $function$;
