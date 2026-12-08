import { describe, expect, it } from "vitest";
import { emptyCartCouponMessage } from "./pos-coupon";

describe("coupon with an empty cart", () => {
  it("repeats the code's own refusal instead of staying silent", () => {
    expect(emptyCartCouponMessage({ ok: false, error: "الكود منتهي" })).toBe("الكود منتهي");
  });

  it("says the code is fine and the cart is what is missing", () => {
    const message = emptyCartCouponMessage({ ok: true, code: "EID10", discount: 0 });
    expect(message).toContain("الكود صحيح");
    expect(message).toContain("السلة");
  });
});
