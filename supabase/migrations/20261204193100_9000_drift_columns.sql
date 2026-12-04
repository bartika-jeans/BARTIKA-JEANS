-- Columns that exist in the production database but were never written as a migration.
alter table public.products add column if not exists description text;
alter table public.store_settings add column if not exists data_epoch bigint not null default 1;
