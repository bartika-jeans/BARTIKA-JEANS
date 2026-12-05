-- Device sync: stock moves as a delta, applied to whatever the cloud holds right now.
-- A sale on the laptop queues -quantity per line, keyed by the sale line id, so a sale
-- rung on another device in the meantime is subtracted from, never overwritten, and a
-- replayed batch is a no-op because the key is recorded once.
create or replace function public.apply_device_stock_delta(p_variant_id uuid, p_delta integer, p_key uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_qty integer;
begin
  if exists (select 1 from public.offline_operations where key = p_key) then
    return jsonb_build_object('applied', false, 'reason', 'already applied');
  end if;

  update public.inventory
     set quantity = greatest(quantity + p_delta, 0), updated_at = now()
   where variant_id = p_variant_id
  returning quantity into v_qty;

  if v_qty is null then
    insert into public.inventory (variant_id, quantity)
    values (p_variant_id, greatest(p_delta, 0))
    on conflict (variant_id) do update
      set quantity = greatest(public.inventory.quantity + p_delta, 0), updated_at = now()
    returning quantity into v_qty;
  end if;

  insert into public.stock_movements (variant_id, movement_type, quantity_delta, reason, reference_id)
  values (p_variant_id, 'sale', p_delta, 'مزامنة بيع من جهاز الكاشير', p_key);

  insert into public.offline_operations (key, kind, result)
  values (p_key, 'device_stock_delta', jsonb_build_object('delta', p_delta, 'quantity', v_qty));

  return jsonb_build_object('applied', true, 'quantity', v_qty);
end $$;

revoke all on function public.apply_device_stock_delta(uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.apply_device_stock_delta(uuid, integer, uuid) to service_role;
