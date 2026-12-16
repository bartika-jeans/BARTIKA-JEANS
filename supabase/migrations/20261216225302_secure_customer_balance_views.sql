-- Customer balances are private account data. Ensure the view runs with the
-- querying user's privileges so the base-table RLS policies are enforced.
alter view public.customer_loyalty set (security_invoker = true);
alter view public.customer_store_credit set (security_invoker = true);
revoke all privileges on public.customer_loyalty, public.customer_store_credit from public, anon;
grant select on public.customer_loyalty, public.customer_store_credit to authenticated;
