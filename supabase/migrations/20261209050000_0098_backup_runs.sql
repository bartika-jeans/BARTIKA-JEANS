-- A backup that fails silently is worse than no backup: nobody learns until a restore is needed.
-- Every attempt now writes a row, so a night with no row means the job never ran at all, and a row
-- with ok = false carries the stage and the table that stopped it.
create table if not exists public.backup_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  source text not null default 'manual' check (source in ('manual', 'cron')),
  stage text not null default 'start',
  ok boolean,
  bytes bigint,
  public_id text,
  table_name text,
  error text
);

alter table public.backup_runs enable row level security;

drop policy if exists "backup runs admin read" on public.backup_runs;
create policy "backup runs admin read" on public.backup_runs
  for select to authenticated using (public.is_admin());

drop policy if exists "backup runs admin write" on public.backup_runs;
create policy "backup runs admin write" on public.backup_runs
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.backup_runs to authenticated;
grant select, insert, update, delete on public.backup_runs to service_role;
