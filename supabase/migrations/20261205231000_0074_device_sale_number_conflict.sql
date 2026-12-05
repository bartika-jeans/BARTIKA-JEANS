-- Device sync: write a sale rung on the laptop, keeping its invoice number when the
-- cloud does not already use it.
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

  -- The laptop numbers its invoices from 1 on its own. If the cloud already uses that
  -- number for a different invoice, the sale still lands, with the next free number,
  -- and the laptop's own number stays on the row as the offline reference.
  if v_invoice is not null and exists (select 1 from public.sales where invoice_number = v_invoice) then
    v_invoice := (select coalesce(max(invoice_number), 0) + 1 from public.sales);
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
