-- Offline invoice numbers: each device reserves a contiguous block of real invoice numbers
-- while online, so an offline sale prints its FINAL number and is never renumbered on sync.
-- A block is only consumed by that device; unused numbers stay reserved (no reuse, no gaps
-- handed to another device). If a device runs out offline, the app falls back to its device
-- number and flags the sale for review instead of guessing a number.

create table if not exists public.invoice_number_blocks (
  id uuid primary key default gen_random_uuid(),
  device_code text not null,
  from_no bigint not null,
  to_no bigint not null,
  next_no bigint not null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  constraint invoice_number_blocks_range check (from_no <= to_no and next_no between from_no and to_no + 1)
);
create index if not exists invoice_number_blocks_device_idx on public.invoice_number_blocks(device_code);

alter table public.invoice_number_blocks enable row level security;
drop policy if exists invoice_blocks_admin_read on public.invoice_number_blocks;
create policy invoice_blocks_admin_read on public.invoice_number_blocks
  for select using (public.is_admin());

-- Reserve a block of real invoice numbers for one device. Admin only; the numbers come from
-- the same sequence the online sales use, so a reserved number can never be issued twice.
create or replace function public.reserve_invoice_block(p_device_code text, p_size integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_from bigint;
  v_to bigint;
  v_n bigint;
begin
  if not public.is_admin() then
    raise exception 'حجز أرقام الفواتير للأدمن فقط';
  end if;
  if coalesce(trim(p_device_code), '') = '' or length(p_device_code) > 20 then
    raise exception 'كود الجهاز غير صحيح';
  end if;
  if p_size is null or p_size < 1 or p_size > 1000 then
    raise exception 'حجم البلوك يجب أن يكون بين 1 و1000';
  end if;

  v_from := nextval('public.sales_invoice_number_seq');
  v_to := v_from;
  for i in 2..p_size loop
    v_n := nextval('public.sales_invoice_number_seq');
    v_to := v_n;
  end loop;

  insert into public.invoice_number_blocks(device_code, from_no, to_no, next_no)
  values (trim(p_device_code), v_from, v_to, v_from);

  return jsonb_build_object('device_code', trim(p_device_code), 'from_no', v_from, 'to_no', v_to, 'next_no', v_from);
end;
$$;

grant execute on function public.reserve_invoice_block(text, integer) to authenticated;

-- A reserved number is valid only while it belongs to this device's block and is still unused.
create or replace function public.invoice_number_is_reserved(p_device_code text, p_invoice_number bigint)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.invoice_number_blocks b
    where b.device_code = trim(p_device_code)
      and p_invoice_number between b.from_no and b.to_no
  ) and not exists (
    select 1 from public.sales s where s.invoice_number = p_invoice_number
  );
$$;
