-- Additive: admin-controlled receipt/invoice layout. Nothing is dropped or rewritten.
alter table public.store_settings
  add column if not exists receipt_config jsonb not null default '{}'::jsonb;
