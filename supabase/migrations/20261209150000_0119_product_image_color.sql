-- Each gallery photo can belong to one colour of the model, so the storefront can show the
-- right photo when the shopper picks a colour. Null means the photo is not tied to a colour and
-- still appears in the gallery for every colour.
alter table public.product_images
  add column if not exists color text;

comment on column public.product_images.color is
  'اللون المرتبط بالصورة: تُعرض الصورة عندما يختار العميل هذا اللون. فارغ = صورة عامة للمعرض.';

create index if not exists product_images_color_idx
  on public.product_images (product_id, lower(color));
