-- Two stock movement kinds for layaway, so a hold and its release are each visible in the movement
-- history instead of hiding inside 'adjustment'. They are separate values rather than one because
-- an adjustment is unique per reference: a hold and a release on the same layaway would collide.
alter type public.stock_movement_type add value if not exists 'layaway_hold';
alter type public.stock_movement_type add value if not exists 'layaway_release';
