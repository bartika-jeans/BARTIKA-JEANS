-- Product text in both languages. Arabic stays the source of truth; English is used by the storefront
-- when the visitor's language is English, and by an English invoice. Missing English falls back to
-- Arabic everywhere, so nothing ever prints empty.

alter table public.products add column if not exists name_en text;
alter table public.products add column if not exists description_en text;

-- The catalog returns both names; the return type changes, so the function is recreated.
drop function if exists public.get_public_catalog();

create or replace function public.get_public_catalog()
returns table (
  product_id uuid,
  product_name text,
  product_name_en text,
  category text,
  sale_price numeric,
  image_url text,
  variant_id uuid,
  size text,
  color text,
  available_quantity integer
)
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.expire_stale_online_orders();

  return query
  select
    p.id,
    p.name,
    p.name_en,
    p.category,
    p.sale_price,
    p.image_url,
    v.id,
    v.size,
    v.color,
    least(5, greatest(0, coalesce(i.quantity,0) - coalesce(i.reserved_quantity,0)))
  from public.products p
  join public.product_variants v on v.product_id = p.id
  left join public.inventory i on i.variant_id = v.id
  where p.is_active = true
    and greatest(0, coalesce(i.quantity,0) - coalesce(i.reserved_quantity,0)) > 0
  order by p.created_at desc, p.name, v.size, v.color;
end;
$$;

revoke all on function public.get_public_catalog() from public;
grant execute on function public.get_public_catalog() to anon, authenticated;
