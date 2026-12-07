-- product_images exists in the live database but no migration ever created it: it was made by
-- hand, so a fresh install or a restore from this repo has no gallery table and the product
-- gallery silently returns nothing (the stand-in showed exactly that: model pages with no photos).
-- This recreates the live shape, policies included.

create table if not exists public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  url text not null,
  public_id text,
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists product_images_product_id_position_idx
  on public.product_images (product_id, position);

alter table public.product_images enable row level security;

drop policy if exists product_images_public_read on public.product_images;
create policy product_images_public_read on public.product_images
  for select using (true);

drop policy if exists product_images_admin_all on public.product_images;
create policy product_images_admin_all on public.product_images
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select on public.product_images to anon, authenticated;
grant insert, update, delete on public.product_images to authenticated;
