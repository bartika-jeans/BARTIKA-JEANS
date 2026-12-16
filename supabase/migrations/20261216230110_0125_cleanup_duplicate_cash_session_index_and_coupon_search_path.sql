-- Remove the duplicate partial unique index; retain the original migration's
-- cash_sessions_one_open_per_seller_idx so the one-open-session rule remains enforced.
drop index if exists public.cash_sessions_one_open_per_seller;

-- All built-ins used by this immutable normalizer live in pg_catalog. An empty
-- search_path prevents object shadowing through caller-controlled schemas.
alter function public.normalize_coupon_code(text) set search_path to '';
