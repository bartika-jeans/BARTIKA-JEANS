-- Offline product creation and price editing (phase 2, products).
-- A device with no internet records a new product or a price change and sends it later. Every
-- operation carries its own key, so a retried request returns the result it already produced and can
-- never create the product twice. A price change carries the price the device saw: if the price on
-- the server moved meanwhile, the change comes back as a conflict instead of overwriting it.
create table if not exists public.offline_operations (
  key uuid primary key,
  kind text not null,
  result jsonb not null default '{}'::jsonb,
  actor_id uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

alter table public.offline_operations enable row level security;

drop policy if exists offline_operations_admin on public.offline_operations;
create policy offline_operations_admin on public.offline_operations
  for select using (public.is_admin());

CREATE OR REPLACE FUNCTION public.apply_offline_product(p_key uuid, p_name text, p_sku text, p_category text, p_cost_price numeric, p_sale_price numeric, p_size text DEFAULT NULL::text, p_color text DEFAULT NULL::text, p_barcode text DEFAULT NULL::text, p_quantity integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_prev jsonb;
  v_existing text;
  v_result jsonb;
  v_barcode text := nullif(trim(coalesce(p_barcode, '')), '');
begin
  if not public.is_admin() then
    raise exception 'إضافة منتج دون اتصال متاحة للأدمن فقط';
  end if;
  if p_key is null then
    raise exception 'مفتاح العملية مطلوب';
  end if;

  select result into v_prev from public.offline_operations where key = p_key;
  if v_prev is not null then
    return v_prev || jsonb_build_object('status', 'duplicate');
  end if;

  if p_quantity is null or p_quantity < 0 then
    raise exception 'الكمية الافتتاحية لا يمكن أن تكون سالبة';
  end if;

  -- A barcode or SKU that already exists is a conflict for a person to settle, never an overwrite.
  if v_barcode is not null then
    select p.name into v_existing
    from public.product_variants v
    join public.products p on p.id = v.product_id
    where v.barcode = v_barcode
    limit 1;
    if v_existing is not null then
      return jsonb_build_object('status', 'conflict', 'reason', 'barcode', 'existing', v_existing);
    end if;
  end if;

  select name into v_existing from public.products where sku = trim(coalesce(p_sku, '')) limit 1;
  if v_existing is not null then
    return jsonb_build_object('status', 'conflict', 'reason', 'sku', 'existing', v_existing);
  end if;

  v_result := public.add_product_with_variants(
    p_name,
    p_sku,
    p_category,
    p_cost_price,
    p_sale_price,
    jsonb_build_array(jsonb_build_object(
      'barcode', v_barcode,
      'size', nullif(trim(coalesce(p_size, '')), ''),
      'color', nullif(trim(coalesce(p_color, '')), ''),
      'opening_quantity', p_quantity
    ))
  );

  v_result := coalesce(v_result, '{}'::jsonb) || jsonb_build_object('status', 'applied');

  insert into public.offline_operations(key, kind, result, actor_id)
  values (p_key, 'product', v_result, auth.uid())
  on conflict (key) do nothing;

  return v_result;
end $function$;

CREATE OR REPLACE FUNCTION public.apply_offline_product_update(p_key uuid, p_product_id uuid, p_name text, p_sale_price numeric, p_expected_sale_price numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_prev jsonb;
  v_current numeric;
  v_name text;
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'تعديل المنتج دون اتصال متاح للأدمن فقط';
  end if;
  if p_key is null then
    raise exception 'مفتاح العملية مطلوب';
  end if;

  select result into v_prev from public.offline_operations where key = p_key;
  if v_prev is not null then
    return v_prev || jsonb_build_object('status', 'duplicate');
  end if;

  select sale_price, name into v_current, v_name from public.products where id = p_product_id for update;
  if not found then
    raise exception 'المنتج غير موجود';
  end if;

  if p_expected_sale_price is not null and v_current <> p_expected_sale_price then
    return jsonb_build_object('status', 'conflict', 'reason', 'price', 'current_price', v_current, 'existing', v_name);
  end if;

  update public.products
  set name = coalesce(nullif(trim(coalesce(p_name, '')), ''), name),
      sale_price = coalesce(p_sale_price, sale_price)
  where id = p_product_id;

  v_result := jsonb_build_object('status', 'applied', 'product_id', p_product_id, 'sale_price', coalesce(p_sale_price, v_current));

  insert into public.offline_operations(key, kind, result, actor_id)
  values (p_key, 'product_update', v_result, auth.uid())
  on conflict (key) do nothing;

  return v_result;
end $function$;

grant execute on function public.apply_offline_product(uuid, text, text, text, numeric, numeric, text, text, text, integer) to authenticated;
grant execute on function public.apply_offline_product_update(uuid, uuid, text, numeric, numeric) to authenticated;
