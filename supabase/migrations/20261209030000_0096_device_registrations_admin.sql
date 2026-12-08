-- device_registrations was created with RLS switched on and no policy at all, so the only thing
-- that could read it was the service role. The gap register found the table missing from the
-- backup; adding it to the export then failed with "permission denied for table
-- device_registrations" because the admin-triggered backup reads with the admin's own session.
-- The shop's own device list is admin data: admins read and manage it, nobody else sees it.
alter table public.device_registrations enable row level security;

drop policy if exists "device registrations admin all" on public.device_registrations;
create policy "device registrations admin all" on public.device_registrations
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- The table was also created without any grant to authenticated, so even with a policy the admin
-- session was refused before RLS was consulted. Grants now match the policy above.
grant select, insert, update, delete on public.device_registrations to authenticated;
