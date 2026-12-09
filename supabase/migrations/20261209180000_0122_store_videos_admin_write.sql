-- The admin screen inserts a row after the file lands on Cloudinary. The table granted only
-- SELECT, so every save came back "permission denied for table store_videos" and the upload
-- looked broken. Writes stay admin-only through the existing policy.
grant insert, update, delete on public.store_videos to authenticated;
