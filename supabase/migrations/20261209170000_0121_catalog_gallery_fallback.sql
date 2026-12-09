-- A product added with only gallery photos must never show an empty card: the catalogue now
-- falls back to the first gallery image when the product's own main image is empty.
CREATE OR REPLACE FUNCTION public.get_public_catalog()
 RETURNS TABLE(product_id uuid, product_sku text, product_name text, product_name_en text, category text, sale_price numeric, image_url text, variant_id uuid, size text, color text, availability text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.expire_stale_online_orders();
  return query
  with base as (
    select
      p.id as product_id, p.sku as product_sku, p.name as product_name, p.name_en as product_name_en,
      p.category, p.sale_price,
      coalesce(
        nullif(p.image_url, ''),
        (select pi.url from public.product_images pi where pi.product_id = p.id order by pi.position, pi.created_at limit 1)
      ) as image_url,
      p.created_at,
      v.id as variant_id, v.size, v.color,
      case when v.availability = 'out' then 'out' else 'available' end as status
    from public.products p
    join public.product_variants v on v.product_id = p.id
    where p.is_active = true
  )
  select b.product_id, b.product_sku, b.product_name, b.product_name_en, b.category, b.sale_price, b.image_url,
         b.variant_id, b.size, b.color, b.status
  from base b
  where b.status <> 'out'
     or exists (select 1 from base b2 where b2.product_id = b.product_id and b2.status <> 'out')
  order by b.created_at desc, b.product_name, b.size, b.color;
end;
$function$;
