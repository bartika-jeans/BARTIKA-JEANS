# Switching loyalty points on

Both loyalty settings are 0.00 today (`store_settings.loyalty_points_per_100` and
`loyalty_point_value`), so the programme is off: a sale earns nothing, no customer holds points,
and the till correctly offers no way to spend them.

The till's payment list is built from the four methods it supports in the UI: نقدي، InstaPay،
فيزا، رصيد المتجر. `create_sale` already accepts `loyalty_points` as a payment method, checks the
balance against the ledger and writes the redeem and earn rows. The missing piece is the option in
the till.

So, before `loyalty_points_per_100` is set above zero:

1. Add نقاط to the till's payment methods, next to رصيد المتجر, so points can be spent.
2. Set `loyalty_point_value` above zero at the same time; the redeem guard refuses every points
   payment while it is zero ("قيمة النقطة غير محددة في إعدادات الولاء").
3. Re-run `bash scripts/pin-live.sh`. The points pins read the live function, not the screen, so
   they will pass either way: they cannot catch a till that earns points nobody can spend.

Until then, earning and spending are both off, which is consistent.
