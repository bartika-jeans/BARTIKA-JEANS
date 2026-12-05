-- Public device builds carry no write token. First run registers this install with the
-- cloud and receives a token scoped to that install, stored on the machine only.
create table if not exists public.device_registrations (
  id uuid primary key default gen_random_uuid(),
  install_id text not null unique,
  device_name text,
  token_hash text not null,
  issued_ip text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked boolean not null default false
);

create index if not exists device_registrations_token_idx on public.device_registrations (token_hash);
create index if not exists device_registrations_ip_idx on public.device_registrations (issued_ip, created_at desc);

alter table public.device_registrations enable row level security;
revoke all on public.device_registrations from public, anon, authenticated;
grant all on public.device_registrations to service_role;
