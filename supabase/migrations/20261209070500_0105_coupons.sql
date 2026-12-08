-- 0105: coupons, and one place that says whether a code may be used and what it takes off.
-- The arithmetic already lives in src/lib/coupons.ts for the screens; this is the same rule in the
-- database, so a code cannot be honoured by a screen and refused (or double-counted) at the till.

create table if not exists public.coupons (
  code text primary key,
  kind text not null check (kind in ('percent', 'fixed')),
  value numeric(12, 2) not null check (value > 0),
  min_total numeric(12, 2) not null default 0 check (min_total >= 0),
  starts_at date,
  ends_at date,
  max_uses integer check (max_uses is null or max_uses > 0),
  used_count integer not null default 0 check (used_count >= 0),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint coupons_percent_range check (kind <> 'percent' or value <= 100),
  constraint coupons_dates_ordered check (starts_at is null or ends_at is null or starts_at <= ends_at)
);

alter table public.coupons enable row level security;

drop policy if exists coupons_read on public.coupons;
create policy coupons_read on public.coupons
  for select to authenticated using (true);

drop policy if exists coupons_admin_write on public.coupons;
create policy coupons_admin_write on public.coupons
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- The code as the shop stores it: no spaces, upper case, Arabic digits folded to Latin ones so a
-- code typed on an Arabic keyboard still matches. Same rule as normalizeCode in src/lib/coupons.ts.
create or replace function public.normalize_coupon_code(p_code text)
returns text
language sql
immutable
as $$
  select upper(regexp_replace(
    translate(trim(coalesce(p_code, '')), '٠١٢٣٤٥٦٧٨٩', '0123456789'),
    '\s+', '', 'g'
  ));
$$;

-- Whether a code may be used on an order of p_subtotal, and what it takes off. Read-only: it does
-- not spend a use. The sale itself is what records the use.
create or replace function public.validate_coupon(p_code text, p_subtotal numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := public.normalize_coupon_code(p_code);
  v_coupon public.coupons%rowtype;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_subtotal numeric := greatest(coalesce(p_subtotal, 0), 0);
  v_discount numeric := 0;
begin
  if v_code = '' then
    return jsonb_build_object('ok', false, 'error', 'اكتب كود الخصم.');
  end if;

  select * into v_coupon from public.coupons where code = v_code;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'الكود غير موجود.');
  end if;

  if not v_coupon.is_active then
    return jsonb_build_object('ok', false, 'error', 'الكود غير مفعل.');
  end if;
  if v_coupon.starts_at is not null and v_today < v_coupon.starts_at then
    return jsonb_build_object('ok', false, 'error', 'الكود لسه مش ساري.');
  end if;
  if v_coupon.ends_at is not null and v_today > v_coupon.ends_at then
    return jsonb_build_object('ok', false, 'error', 'الكود انتهت صلاحيته.');
  end if;
  if v_coupon.max_uses is not null and v_coupon.used_count >= v_coupon.max_uses then
    return jsonb_build_object('ok', false, 'error', 'الكود خلص عدد مرات الاستخدام.');
  end if;
  if v_subtotal <= 0 then
    return jsonb_build_object('ok', false, 'error', 'مفيش طلب يتطبق عليه الكود.');
  end if;
  if v_subtotal < v_coupon.min_total then
    return jsonb_build_object(
      'ok', false,
      'error', 'الكود بيتطبق على طلبات من '
        || replace(translate(trim(to_char(v_coupon.min_total, 'FM999999999990.00')), '0123456789.', '٠١٢٣٤٥٦٧٨٩٫'), '٫٠٠', '')
        || ' جنيه وأكتر.'
    );
  end if;

  v_discount := round(least(
    case when v_coupon.kind = 'percent' then v_subtotal * least(v_coupon.value, 100) / 100 else v_coupon.value end,
    v_subtotal
  ), 2);

  return jsonb_build_object(
    'ok', true,
    'code', v_coupon.code,
    'kind', v_coupon.kind,
    'value', v_coupon.value,
    'discount', v_discount,
    'takes_nothing', v_discount <= 0
  );
end;
$$;

revoke all on function public.validate_coupon(text, numeric) from public, anon;
grant execute on function public.validate_coupon(text, numeric) to authenticated;
revoke all on function public.normalize_coupon_code(text) from public, anon;
grant execute on function public.normalize_coupon_code(text) to authenticated;
