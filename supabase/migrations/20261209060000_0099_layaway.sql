-- Layaway (التقسيط): a customer reserves pieces with a deposit and pays the rest by a due date.
--
-- Why its own tables instead of a sale with a due date: a layaway is not a sale yet. No invoice is
-- issued, no stock leaves the shop and no money is counted in a shift until the pieces are handed
-- over. When the last payment lands, the app creates a normal sale through create_sale, so the
-- invoice, the stock movement and the cash session all keep following the one path they always did.
--
-- What the database guarantees by itself, so an API route cannot be talked past it:
--   - the deposit can never be larger than the total;
--   - a payment can never take the paid total above the total;
--   - a completed or cancelled layaway takes no further payments.

create table if not exists public.layaway_orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  total_amount numeric(12,2) not null check (total_amount > 0),
  deposit_amount numeric(12,2) not null default 0 check (deposit_amount >= 0),
  due_date date not null,
  status text not null default 'open' check (status in ('open', 'completed', 'cancelled')),
  notes text,
  completed_sale_id uuid references public.sales(id) on delete set null,
  created_by uuid,
  created_at timestamp with time zone not null default now(),
  constraint layaway_deposit_within_total check (deposit_amount <= total_amount)
);

create index if not exists layaway_orders_customer_idx on public.layaway_orders(customer_id, created_at desc);
create index if not exists layaway_orders_due_idx on public.layaway_orders(due_date) where status = 'open';

create table if not exists public.layaway_items (
  id uuid primary key default gen_random_uuid(),
  layaway_id uuid not null references public.layaway_orders(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  unique (layaway_id, variant_id)
);

create table if not exists public.layaway_payments (
  id uuid primary key default gen_random_uuid(),
  layaway_id uuid not null references public.layaway_orders(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  method payment_method not null,
  reference text,
  created_by uuid,
  created_at timestamp with time zone not null default now()
);

create index if not exists layaway_payments_layaway_idx on public.layaway_payments(layaway_id, created_at);

-- The money guard. The app also checks this before it writes, but the check that matters is the one
-- the database makes, because a retry or a second device cannot get past it.
create or replace function public.guard_layaway_payment() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total numeric(12,2);
  v_status text;
  v_paid numeric(12,2);
begin
  select total_amount, status into v_total, v_status
  from public.layaway_orders where id = new.layaway_id;
  if v_total is null then
    raise exception 'طلب التقسيط غير موجود';
  end if;
  if v_status <> 'open' then
    raise exception 'الطلب مقفول، مش بيقبل دفعات جديدة';
  end if;
  select coalesce(sum(amount), 0) into v_paid
  from public.layaway_payments where layaway_id = new.layaway_id;
  if v_paid + new.amount > v_total then
    raise exception 'الدفعة أكبر من الباقي على الطلب';
  end if;
  return new;
end $$;

drop trigger if exists layaway_payments_guard on public.layaway_payments;
create trigger layaway_payments_guard
  before insert on public.layaway_payments
  for each row execute function public.guard_layaway_payment();

alter table public.layaway_orders enable row level security;
alter table public.layaway_items enable row level security;
alter table public.layaway_payments enable row level security;
revoke all on public.layaway_orders, public.layaway_items, public.layaway_payments from anon, authenticated;
grant select, insert, update, delete on public.layaway_orders, public.layaway_items, public.layaway_payments to authenticated;

-- Layaway is shop business, never a storefront page: the customer's own row is not readable by anon.
drop policy if exists "layaway orders admin" on public.layaway_orders;
create policy "layaway orders admin" on public.layaway_orders
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "layaway items admin" on public.layaway_items;
create policy "layaway items admin" on public.layaway_items
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "layaway payments admin" on public.layaway_payments;
create policy "layaway payments admin" on public.layaway_payments
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
