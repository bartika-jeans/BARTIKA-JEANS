-- Offline stock adjustment (phase 2): a device with no internet records a stock change and sends it
-- later. The operation carries its own idempotency key, so replaying it can never apply twice, and an
-- expected quantity so a change made elsewhere meanwhile comes back as a conflict instead of silently
-- overwriting the other person's count.
create unique index if not exists stock_movements_adjustment_key
  on public.stock_movements(reference_id)
  where movement_type = 'adjustment' and reference_id is not null;

CREATE OR REPLACE FUNCTION public.apply_stock_adjustment(p_key uuid, p_variant_id uuid, p_delta integer, p_reason text DEFAULT ''::text, p_expected_quantity integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_qty integer;
  v_new integer;
  v_movement uuid;
begin
  if not public.is_admin() then
    raise exception 'تعديل المخزون متاح للأدمن فقط';
  end if;
  if p_key is null then
    raise exception 'مفتاح العملية مطلوب';
  end if;
  if p_variant_id is null then
    raise exception 'الصنف مطلوب';
  end if;
  if p_delta is null or p_delta = 0 then
    raise exception 'التعديل لازم يكون رقمًا غير صفر';
  end if;
  if abs(p_delta) > 100000 then
    raise exception 'التعديل كبير جدًا';
  end if;

  -- A retried request (timeout, reconnect) returns the state it already produced.
  select id into v_movement
  from public.stock_movements
  where movement_type = 'adjustment' and reference_id = p_key
  limit 1;
  if v_movement is not null then
    select quantity into v_new from public.inventory where variant_id = p_variant_id;
    return jsonb_build_object('status', 'duplicate', 'quantity', v_new);
  end if;

  select quantity into v_qty from public.inventory where variant_id = p_variant_id for update;
  if not found then
    raise exception 'الصنف غير موجود في سجل المخزون';
  end if;

  -- Someone else changed the count after this device took its snapshot: report it, change nothing.
  if p_expected_quantity is not null and p_expected_quantity <> v_qty then
    return jsonb_build_object('status', 'conflict', 'current_quantity', v_qty);
  end if;

  v_new := v_qty + p_delta;
  if v_new < 0 then
    raise exception 'الكمية بعد التعديل لا يمكن أن تكون أقل من صفر';
  end if;

  update public.inventory set quantity = v_new, updated_at = now() where variant_id = p_variant_id;
  insert into public.stock_movements(variant_id, movement_type, quantity_delta, reason, reference_id, actor_id)
  values (p_variant_id, 'adjustment', p_delta,
          coalesce(nullif(btrim(p_reason), ''), 'تعديل مخزون دون اتصال'),
          p_key, auth.uid());

  return jsonb_build_object('status', 'applied', 'quantity', v_new);
end $function$;

grant execute on function public.apply_stock_adjustment(uuid, uuid, integer, text, integer) to authenticated;
