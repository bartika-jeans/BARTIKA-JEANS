-- Manual stock in / correction from the inventory page.
-- Same ledger the purchases and stocktake paths use (inventory + stock_movements + audit_logs),
-- but without a supplier invoice. Admin only. Never lets stock go below zero.
create or replace function public.adjust_stock(p_variant_id uuid, p_delta integer, p_reason text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_before int; v_after int; v_reason text;
begin
  if not public.is_admin() then raise exception 'هذه العملية للأدمن فقط'; end if;
  if p_delta is null or p_delta = 0 then raise exception 'اكتب كمية غير صفر'; end if;
  if abs(p_delta) > 100000 then raise exception 'كمية غير منطقية'; end if;
  perform 1 from public.product_variants where id = p_variant_id;
  if not found then raise exception 'متغير المنتج غير موجود'; end if;
  insert into public.inventory(variant_id, quantity) values (p_variant_id, 0) on conflict (variant_id) do nothing;
  select quantity into v_before from public.inventory where variant_id = p_variant_id for update;
  v_after := v_before + p_delta;
  if v_after < 0 then raise exception 'الرصيد الحالي % ولا يمكن خصم %', v_before, -p_delta; end if;
  update public.inventory set quantity = v_after, updated_at = now() where variant_id = p_variant_id;
  v_reason := coalesce(nullif(btrim(p_reason), ''), case when p_delta > 0 then 'إضافة كمية يدويًا' else 'تصحيح كمية يدويًا' end);
  insert into public.stock_movements(variant_id, movement_type, quantity_delta, reason, actor_id)
    values (p_variant_id, 'adjustment', p_delta, v_reason, auth.uid());
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, details)
    values (auth.uid(), 'adjust_stock', 'variant', p_variant_id, jsonb_build_object('before', v_before, 'after', v_after, 'delta', p_delta, 'reason', v_reason));
  return jsonb_build_object('before', v_before, 'after', v_after);
end $$;
revoke all on function public.adjust_stock(uuid, integer, text) from public;
grant execute on function public.adjust_stock(uuid, integer, text) to authenticated;
