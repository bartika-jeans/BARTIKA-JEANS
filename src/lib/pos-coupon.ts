/**
 * What the till says when a coupon is applied with an empty cart.
 *
 * The apply button used to be disabled while the cart was empty, so a cashier who typed a code
 * and pressed it got nothing at all: no message, no discount, no clue whether the code was wrong,
 * expired, or simply waiting for a line. The button now always answers. This decides the answer.
 */
export type CouponProbe =
  | { ok: true; code: string; discount: number }
  | { ok: false; error: string };

export function emptyCartCouponMessage(probe: CouponProbe): string {
  if (!probe.ok) return probe.error;
  return "الكود صحيح، بس مفيش أصناف في السلة؛ أضف صنفًا الأول وهيظهر الخصم.";
}
