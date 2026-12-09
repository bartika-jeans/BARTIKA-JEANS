-- A device can no longer give itself a token. Registration needs a code the shop owner holds.
--
-- Why: /api/device/register answered any caller, so a stranger could hold a valid device token
-- within the rate limit, and a device token opens a customer's deposit receipt. The token is the
-- device's only credential; it has to be handed out by the shop, not by the endpoint.
--
-- The code itself is never stored: only its sha256 hash, so a database read cannot recover a code
-- that is still valid. Rotating creates a new row and revokes the old one, so a rotated code stops
-- working at once. Devices already registered keep their tokens; the code is only asked of an
-- install the shop has never enrolled.

create table if not exists public.device_enrollment_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null,
  label text,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz
);

create index if not exists device_enrollment_codes_active_idx
  on public.device_enrollment_codes (created_at desc)
  where revoked_at is null;

alter table public.device_enrollment_codes enable row level security;
-- No policy: only the server, with the service key, reads or writes this table.
grant all on public.device_enrollment_codes to service_role;
-- The service role is the only one allowed through, and on a counter database it does not carry
-- BYPASSRLS the way a hosted project's does, so the policy says it explicitly.
drop policy if exists device_enrollment_codes_service on public.device_enrollment_codes;
create policy device_enrollment_codes_service on public.device_enrollment_codes
  for all to service_role using (true) with check (true);

-- Every attempt is kept, refused ones included, so the owner can see someone trying.
create table if not exists public.device_registration_attempts (
  id bigserial primary key,
  at timestamptz not null default now(),
  install_id text,
  device_name text,
  ip text,
  outcome text not null,
  reason text
);

create index if not exists device_registration_attempts_at_idx
  on public.device_registration_attempts (at desc);

alter table public.device_registration_attempts enable row level security;
grant all on public.device_registration_attempts to service_role;
grant usage, select on sequence public.device_registration_attempts_id_seq to service_role;
drop policy if exists device_registration_attempts_service on public.device_registration_attempts;
create policy device_registration_attempts_service on public.device_registration_attempts
  for all to service_role using (true) with check (true);

-- The registration route writes this table with the service key. On a hosted project service_role
-- bypasses RLS; on a counter database it does not, so the policy is stated for it here.
drop policy if exists device_registrations_service on public.device_registrations;
create policy device_registrations_service on public.device_registrations
  for all to service_role using (true) with check (true);
