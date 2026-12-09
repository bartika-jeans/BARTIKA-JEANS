-- The storefront never reads store_settings directly: the table is closed to the anon role (a direct
-- select returns no rows, checked against production), and everything public goes through this
-- function. The WhatsApp button therefore found no number on the live site even though the column
-- was filled. Add the number to the public function so the button can read it.
drop function if exists public.get_public_store_settings();

create function public.get_public_store_settings()
returns table(
  store_name text,
  store_name_ar text,
  logo_url text,
  phone text,
  address text,
  whatsapp_url text,
  whatsapp_number text,
  facebook_url text,
  instagram_url text,
  tiktok_url text
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    s.store_name, s.store_name_ar, s.logo_url, s.phone, s.address,
    s.whatsapp_url, s.whatsapp_number, s.facebook_url, s.instagram_url, s.tiktok_url
  from public.store_settings s
  where s.id = 1
  limit 1;
$function$;

grant execute on function public.get_public_store_settings() to anon, authenticated;
