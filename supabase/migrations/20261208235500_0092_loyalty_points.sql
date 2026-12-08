-- Loyalty points: a customer earns points on what they pay, and spends them later.
--
-- Same shape as store credit and for the same reason: a signed ledger, never a balance
-- column. Points are whole numbers; a positive row is points earned, a negative row is
-- points spent. The balance is the sum, so every point has a document and an actor.
--
-- The rate is the shop owner's decision, so it ships switched off: 0 points per 100 EGP
-- means nothing is awarded until he sets a number in settings. Point value is what one
-- point is worth when spent, also his call, also 0 until he sets it.

alter table public.store_settings
  add column if not exists loyalty_points_per_100 numeric(6,2) not null default 0,
  add column if not exists loyalty_point_value numeric(8,2) not null default 0;

create table if not exists public.loyalty_entries (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  points integer not null check (points <> 0),
  kind text not null check (kind in ('earn', 'redeem', 'adjust')),
  sale_id uuid references public.sales(id) on delete set null,
  note text,
  created_by uuid,
  created_at timestamp with time zone not null default now()
);

create index if not exists loyalty_entries_customer_idx
  on public.loyalty_entries(customer_id, created_at desc);

alter table public.loyalty_entries enable row level security;
revoke all on public.loyalty_entries from anon, authenticated;
grant select on public.loyalty_entries to authenticated;
drop policy if exists "loyalty read" on public.loyalty_entries;
create policy "loyalty read" on public.loyalty_entries
  for select to authenticated using (true);

create or replace view public.customer_loyalty as
  select customer_id, sum(points)::integer as points, max(created_at) as last_movement_at
  from public.loyalty_entries
  group by customer_id;
grant select on public.customer_loyalty to authenticated;
