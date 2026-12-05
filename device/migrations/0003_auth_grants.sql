-- The admin UI calls functions that read auth.uid() (financial reports, staff checks).
-- Locally the auth schema is ours to create, so hand the app's roles the same access
-- the hosted project gives them; without this /reports fails with
-- "permission denied for schema auth" while the till keeps working.
grant usage on schema auth to anon, authenticated, service_role;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'auth'
  loop
    execute format('grant execute on function %s to anon, authenticated, service_role', f.sig);
  end loop;
end $$;
