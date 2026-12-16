-- These aggregates contain customer financial/loyalty balances.
-- SECURITY INVOKER ensures the underlying table RLS policies apply to the caller.
-- The source tables intentionally grant SELECT only to authenticated users.

alter view public.customer_loyalty set (security_invoker = true);
alter view public.customer_store_credit set (security_invoker = true);

revoke all privileges on public.customer_loyalty, public.customer_store_credit from public, anon;
grant select on public.customer_loyalty, public.customer_store_credit to authenticated;
