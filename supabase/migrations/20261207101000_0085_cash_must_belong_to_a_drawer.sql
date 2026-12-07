-- Cash that belongs to no drawer never shows up in any shift close, so the money is
-- on the premises and invisible to reconciliation. A storefront collection or refund
-- could be recorded as cash with cash_session_id left empty.
--
-- Rule: any cash movement on a storefront order must point at a cash session.
-- Non-cash methods (instapay, visa) are unaffected and keep working without a drawer.

CREATE OR REPLACE FUNCTION public.require_drawer_for_cash()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
begin
  if new.payment_method = 'cash' and new.cash_session_id is null then
    raise exception 'تحصيل أو رد النقدية لازم يكون مرتبط بوردية مفتوحة';
  end if;
  return new;
end;
$function$;

DROP TRIGGER IF EXISTS trg_online_payment_requires_drawer ON public.online_order_payments;
CREATE TRIGGER trg_online_payment_requires_drawer
BEFORE INSERT ON public.online_order_payments
FOR EACH ROW EXECUTE FUNCTION public.require_drawer_for_cash();

DROP TRIGGER IF EXISTS trg_online_refund_requires_drawer ON public.online_order_refunds;
CREATE TRIGGER trg_online_refund_requires_drawer
BEFORE INSERT ON public.online_order_refunds
FOR EACH ROW EXECUTE FUNCTION public.require_drawer_for_cash();
