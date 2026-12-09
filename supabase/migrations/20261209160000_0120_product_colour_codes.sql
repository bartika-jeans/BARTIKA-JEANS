-- The model code belongs to the colour, not to the product: 01 VINTAGE BLUE, 02 LIGHT BLUE,
-- 03 BLACK WASHED are three different models of the same cut. The storefront shows the code of
-- the colour the shopper picked, and the variant barcode starts with that same code so the
-- printed label and the page agree.
create table if not exists public.product_colours (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  color text not null,
  code text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists product_colours_product_color_key
  on public.product_colours (product_id, lower(color));

alter table public.product_colours enable row level security;

drop policy if exists product_colours_public_read on public.product_colours;
create policy product_colours_public_read on public.product_colours
  for select using (true);

drop policy if exists product_colours_admin_all on public.product_colours;
create policy product_colours_admin_all on public.product_colours
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select on public.product_colours to anon, authenticated;
grant insert, update, delete on public.product_colours to authenticated;

-- Seed the codes the shop already uses on this model.
insert into public.product_colours (product_id, color, code)
select p.id, v.color, v.code
from public.products p
join (values ('VINTAGE BLUE', '01'), ('LIGHT BLUE', '02'), ('BLACK WASHED', '03')) as v(color, code) on true
where p.sku = '01'
on conflict do nothing;
