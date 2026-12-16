-- These aggregates contain customer financial/loyalty balances.
-- SECURITY INVOKER ensures the underlying table RLS policies apply to the caller.
-- The source tables intentionally grant SELECT only to authenticated users.

alter view public.customer_loyalty set (security_invoker = true);
alter view public.customer_store_credit set (security_invoker = true);

revoke all privileges on public.customer_loyalty, public.customer_store_credit from public, anon;
grant select on public.customer_loyalty, public.customer_store_credit to authenticated;

-- The till consumes a number through an authenticated local session. Keep that grant,
-- but remove PostgreSQL's default PUBLIC execute grant so anonymous callers cannot burn
-- numbers from the current reserved block.
revoke execute on function public.take_device_invoice_number() from public, anon;
grant execute on function public.take_device_invoice_number() to authenticated;
