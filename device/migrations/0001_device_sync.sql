-- Device-only migration. Applied to the laptop database, never to the cloud project.
-- It adds the durable outbox that carries offline writes to the cloud when a
-- connection appears. Nothing here changes how the app reads or writes locally.

create table if not exists public.device_outbox (
  seq bigserial primary key,
  entity text not null,
  entity_id text,
  op text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  synced_at timestamptz,
  attempts integer not null default 0,
  last_error text
);
create index if not exists device_outbox_pending_idx on public.device_outbox (seq) where synced_at is null;

create table if not exists public.device_sync_state (
  id integer primary key check (id = 1),
  online boolean not null default false,
  last_attempt_at timestamptz,
  last_ok_at timestamptz,
  last_error text
);
insert into public.device_sync_state (id) values (1) on conflict (id) do nothing;

alter table public.device_outbox enable row level security;
alter table public.device_sync_state enable row level security;

drop policy if exists device_outbox_read on public.device_outbox;
create policy device_outbox_read on public.device_outbox for select using (true);
drop policy if exists device_sync_state_read on public.device_sync_state;
create policy device_sync_state_read on public.device_sync_state for select using (true);

-- Every business write lands in the outbox in the same transaction as the write
-- itself, so a sale cannot exist without its sync record, and closing the app
-- cannot lose it.
create or replace function public.device_capture_write() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare v_row jsonb; v_op text;
begin
  if tg_op = 'DELETE' then v_row := to_jsonb(old); v_op := 'delete';
  else v_row := to_jsonb(new); v_op := lower(tg_op); end if;
  insert into public.device_outbox(entity, entity_id, op, payload)
  values (tg_table_name, v_row ->> 'id', v_op, v_row);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['cash_sessions','customers','products','product_variants','sales','sale_items','payments','expenses'] loop
    if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = t) then
      execute format('drop trigger if exists device_capture on public.%I', t);
      execute format('create trigger device_capture after insert or update or delete on public.%I for each row execute function public.device_capture_write()', t);
    end if;
  end loop;
end $$;
