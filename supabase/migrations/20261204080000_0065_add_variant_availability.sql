-- Adding a size from the admin can set its store status, including a size with zero stock.
CREATE OR REPLACE FUNCTION public.add_product_variants(p_product_id uuid, p_variants jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_variant_id uuid;
  v_barcode text;
  v_size text;
  v_color text;
  v_qty integer;
  v_item jsonb;
  v_added jsonb := '[]'::jsonb;
  v_count integer;
  v_availability text;
begin
  if not public.is_admin() then
    raise exception 'تعديل المنتجات للأدمن فقط';
  end if;

  if not exists (select 1 from public.products where id = p_product_id) then
    raise exception 'المنتج غير موجود';
  end if;

  if jsonb_typeof(p_variants) is distinct from 'array' then
    raise exception 'يجب إضافة متغير واحد على الأقل';
  end if;

  v_count := jsonb_array_length(p_variants);
  if v_count < 1 or v_count > 50 then
    raise exception 'عدد المتغيرات الجديدة يجب أن يكون بين 1 و50';
  end if;

  for v_item in select value from jsonb_array_elements(p_variants)
  loop
    if jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'بيانات أحد المتغيرات غير صحيحة';
    end if;

    v_size := nullif(trim(coalesce(v_item->>'size', '')), '');
    v_color := nullif(trim(coalesce(v_item->>'color', '')), '');
    v_qty := coalesce(nullif(v_item->>'opening_quantity', '')::integer, 0);
    v_barcode := nullif(trim(coalesce(v_item->>'barcode', '')), '');

    if v_qty < 0 then
      raise exception 'الكمية الافتتاحية لا يمكن أن تكون سالبة';
    end if;
    if v_barcode is not null and length(v_barcode) > 64 then
      raise exception 'الباركود أطول من الحد المسموح';
    end if;
    if v_size is not null and length(v_size) > 40 then
      raise exception 'اسم المقاس أطول من الحد المسموح';
    end if;
    if v_color is not null and length(v_color) > 60 then
      raise exception 'اسم اللون أطول من الحد المسموح';
    end if;
  end loop;

  -- No duplicate barcode inside the payload.
  if exists (
    select 1 from (
      select lower(nullif(trim(coalesce(value->>'barcode', '')), '')) as barcode, count(*) as c
      from jsonb_array_elements(p_variants)
      group by 1
    ) d where barcode is not null and c > 1
  ) then
    raise exception 'لا يمكن تكرار نفس الباركود داخل الطلب';
  end if;

  -- No duplicate size/color inside the payload.
  if exists (
    select 1 from (
      select lower(coalesce(trim(value->>'size'), '')) || '::' || lower(coalesce(trim(value->>'color'), '')) as combo, count(*) as c
      from jsonb_array_elements(p_variants)
      group by 1
    ) d where c > 1
  ) then
    raise exception 'لا يمكن تكرار نفس المقاس واللون داخل الطلب';
  end if;

  -- No size/color that already exists on this product.
  if exists (
    select 1
    from jsonb_array_elements(p_variants) v
    join public.product_variants pv
      on pv.product_id = p_product_id
     and lower(coalesce(pv.size, '')) = lower(coalesce(trim(v->>'size'), ''))
     and lower(coalesce(pv.color, '')) = lower(coalesce(trim(v->>'color'), ''))
  ) then
    raise exception 'مقاس ولون موجودين بالفعل في هذا المنتج';
  end if;

  for v_item in select value from jsonb_array_elements(p_variants)
  loop
    v_barcode := nullif(trim(coalesce(v_item->>'barcode', '')), '');
    v_size := nullif(trim(coalesce(v_item->>'size', '')), '');
    v_color := nullif(trim(coalesce(v_item->>'color', '')), '');
    v_qty := coalesce(nullif(v_item->>'opening_quantity', '')::integer, 0);

    if v_barcode is null then
      v_barcode := 'BJK-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
    end if;

    v_availability := coalesce(nullif(trim(coalesce(v_item->>'availability','')), ''), 'available');
    if v_availability not in ('available','storage','out') then
      v_availability := 'available';
    end if;

    insert into public.product_variants(product_id, barcode, size, color, availability)
    values (p_product_id, v_barcode, v_size, v_color, v_availability)
    returning id into v_variant_id;

    insert into public.inventory(variant_id, quantity)
    values (v_variant_id, v_qty);

    if v_qty > 0 then
      insert into public.stock_movements(variant_id, movement_type, quantity_delta, reason, actor_id)
      values (v_variant_id, 'opening', v_qty, 'رصيد افتتاحي عند إضافة مقاس/لون للمنتج', auth.uid());
    end if;

    v_added := v_added || jsonb_build_array(jsonb_build_object(
      'variant_id', v_variant_id, 'barcode', v_barcode,
      'size', v_size, 'color', v_color, 'opening_quantity', v_qty));
  end loop;

  return v_added;
end;
$function$;

