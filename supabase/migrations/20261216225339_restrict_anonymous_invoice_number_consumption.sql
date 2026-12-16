-- The till consumes numbers through an authenticated local session.
-- Remove PostgreSQL's default PUBLIC execute grant so anonymous callers cannot
-- burn invoice numbers from a reserved device block.
revoke execute on function public.take_device_invoice_number() from public, anon;
grant execute on function public.take_device_invoice_number() to authenticated;
