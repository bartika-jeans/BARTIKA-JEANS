-- Self signup used to hand anyone who signed up a live seller account: profiles.role defaulted to
-- 'seller' and profiles.is_active defaulted to true, so a stranger could open a drawer and read
-- customers. Public signup is switched off in the project's auth settings (disable_signup = true);
-- this makes a future account inert as well, so a mistake in those settings cannot mint a seller.
alter table public.profiles alter column is_active set default false;
