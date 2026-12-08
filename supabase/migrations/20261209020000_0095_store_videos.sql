-- Store videos: the owner uploads a video from the admin settings page and it shows on the store.
--
-- Two places a video can appear, and the same row serves both:
--   product_id null  -> the storefront home page videos section, in `position` order
--   product_id set   -> that product's page, above the size picker
--
-- The file itself lives on Cloudinary (already configured and free for this shop), the row keeps
-- the public id and the delivery URLs so the store never has to call Cloudinary to render a page.
-- `is_visible` is the show/hide switch: a hidden video is never read by the storefront.

create table if not exists public.store_videos (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 120),
  public_id text not null,
  video_url text not null,
  poster_url text,
  product_id uuid references public.products(id) on delete cascade,
  position integer not null default 0,
  is_visible boolean not null default true,
  created_by uuid,
  created_at timestamp with time zone not null default now()
);

create index if not exists store_videos_home_idx
  on public.store_videos(position, created_at desc)
  where product_id is null;

create index if not exists store_videos_product_idx
  on public.store_videos(product_id, position)
  where product_id is not null;

alter table public.store_videos enable row level security;
revoke all on public.store_videos from anon, authenticated;
grant select on public.store_videos to anon, authenticated;

-- The storefront reads only visible videos; the admin writes through the service role.
drop policy if exists "store videos are public when visible" on public.store_videos;
create policy "store videos are public when visible" on public.store_videos
  for select to anon, authenticated using (is_visible = true);

-- Writing is for an admin only, checked in the database so the API route cannot be talked past.
drop policy if exists "store videos admin write" on public.store_videos;
create policy "store videos admin write" on public.store_videos
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
