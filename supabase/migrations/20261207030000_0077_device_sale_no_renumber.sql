-- The invoice number on a printed receipt is final. A device now issues numbers from the
-- block it reserved while online (0052/0053), so a collision means a bug, not a normal case:
-- the sale is refused and reported instead of being silently moved to max+1.
-- Device sync: a sale keeps the invoice number printed on its receipt. Never renumbered.
-- sales.invoice_number is GENERATED ALWAYS, so a plain REST insert cannot carry the
-- laptop's number; insert with OVERRIDING SYSTEM VALUE and move the cloud sequence.
-- Idempotent: an existing id is a no-op, so a replayed batch cannot duplicate an invoice.
create or replace function public.apply_device_sale(p_row jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid := (p_row ->> 'id')::uuid;
  v_invoice bigint := nullif(p_row ->> 'invoice_number', '')::bigint;
  v_device_invoice bigint := nullif(p_row ->> 'invoice_number', '')::bigint;
begin
  if exists (select 1 from public.sales where id = v_id) then
    return jsonb_build_object('id', v_id, 'applied', false);
  end if;

  -- The number on the receipt is final. If the cloud already uses it for a different
  -- invoice the sale is refused and reported, never moved to another number: a receipt
  -- that says 335 must always be the sale the cloud calls 335.
  if v_invoice is not null and exists (select 1 from public.sales where invoice_number = v_invoice) then
    raise exception 'رقم الفاتورة % مستخدم بالفعل في المتجر؛ لم تُعتمد الفاتورة', v_invoice;
  end if;

  insert into public.sales (
    id, invoice_number, idempotency_key, seller_id, customer_id, subtotal,
    discount_percent, discount_amount, total, paid, due, status, created_at,
    cash_session_id, source_online_order_id, shipping_amount, offline_ref)
  overriding system value
  values (
    v_id, v_invoice,
    nullif(p_row ->> 'idempotency_key', '')::uuid,
    (p_row ->> 'seller_id')::uuid,
    nullif(p_row ->> 'customer_id', '')::uuid,
    (p_row ->> 'subtotal')::numeric,
    coalesce(nullif(p_row ->> 'discount_percent', '')::numeric, 0),
    coalesce(nullif(p_row ->> 'discount_amount', '')::numeric, 0),
    (p_row ->> 'total')::numeric,
    coalesce(nullif(p_row ->> 'paid', '')::numeric, 0),
    coalesce(nullif(p_row ->> 'due', '')::numeric, 0),
    coalesce(nullif(p_row ->> 'status', '')::sale_status, 'completed'),
    coalesce(nullif(p_row ->> 'created_at', '')::timestamptz, now()),
    nullif(p_row ->> 'cash_session_id', '')::uuid,
    nullif(p_row ->> 'source_online_order_id', '')::uuid,
    coalesce(nullif(p_row ->> 'shipping_amount', '')::numeric, 0),
    coalesce(nullif(p_row ->> 'offline_ref', ''), 'device-invoice-' || v_device_invoice::text))
  on conflict (id) do nothing;

  if v_invoice is not null then
    perform setval(
      pg_get_serial_sequence('public.sales', 'invoice_number'),
      greatest(v_invoice, (select coalesce(max(invoice_number), 0) from public.sales)));
  end if;

  return jsonb_build_object('id', v_id, 'applied', true);
end $$;

revoke all on function public.apply_device_sale(jsonb) from public, anon, authenticated;
grant execute on function public.apply_device_sale(jsonb) to service_role;
