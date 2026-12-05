-- Device-only: stock travels as a delta, one row per sale line.
-- A sale rung on the laptop queues -quantity for each variant, keyed by the sale line's
-- own id. The cloud applies the delta to whatever it holds at that moment, so a sale on
-- another device is subtracted from, never overwritten. The key makes a replay a no-op.
create or replace function public.device_capture_stock_delta() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  insert into public.device_outbox(entity, entity_id, op, payload)
  values ('stock_delta', new.id, 'insert',
    jsonb_build_object('variant_id', new.variant_id, 'delta', -new.quantity, 'key', new.id));
  return null;
end $$;

drop trigger if exists device_stock_delta on public.sale_items;
create trigger device_stock_delta after insert on public.sale_items
for each row execute function public.device_capture_stock_delta();
