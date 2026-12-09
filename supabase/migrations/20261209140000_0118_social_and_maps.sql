-- The storefront shows the shop's own social pages and a Maps button. Facebook, Instagram and TikTok
-- already had columns; YouTube, Telegram and X did not, and the Maps button needs either a saved link
-- or coordinates. The public settings function carries all of them, because the table itself is
-- closed to the anon role.
alter table public.store_settings add column if not exists youtube_url text;
alter table public.store_settings add column if not exists telegram_url text;
alter table public.store_settings add column if not exists x_url text;
alter table public.store_settings add column if not exists maps_url text;
alter table public.store_settings add column if not exists maps_lat numeric;
alter table public.store_settings add column if not exists maps_lng numeric;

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
  tiktok_url text,
  youtube_url text,
  telegram_url text,
  x_url text,
  maps_url text,
  maps_lat numeric,
  maps_lng numeric
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    s.store_name, s.store_name_ar, s.logo_url, s.phone, s.address,
    s.whatsapp_url, s.whatsapp_number,
    s.facebook_url, s.instagram_url, s.tiktok_url,
    s.youtube_url, s.telegram_url, s.x_url,
    s.maps_url, s.maps_lat, s.maps_lng
  from public.store_settings s
  where s.id = 1
  limit 1;
$function$;

grant execute on function public.get_public_store_settings() to anon, authenticated;
