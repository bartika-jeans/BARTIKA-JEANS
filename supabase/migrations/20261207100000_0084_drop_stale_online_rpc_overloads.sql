-- Two online-checkout RPCs ended up with two live signatures each: the older
-- definition was never dropped when the newer one (with an extra optional
-- argument) was created. PostgREST cannot choose between two candidates when
-- every argument has a default, so every call failed with PGRST203
-- "Could not choose the best candidate function" - which meant the deposit was
-- never attached to a storefront order and the customer was asked for a deposit
-- the shop could never see or confirm.
--
-- Keep the newest definition of each (it is a superset of the older one) and
-- drop the stale signature.

DROP FUNCTION IF EXISTS public.attach_online_order_details(uuid, numeric, numeric, text, text, text);
DROP FUNCTION IF EXISTS public.confirm_online_order_deposit(uuid, public.payment_method, text, uuid);
