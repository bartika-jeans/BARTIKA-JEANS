import { describe, expect, it } from "vitest";
import { couponDiscount, couponError, couponTakesNothing, normalizeCode, remainingUses, type Coupon } from "./coupons";

const base: Coupon = {
  code: "EID10",
  kind: "percent",
  value: 10,
  minTotal: 0,
  startsAt: null,
  endsAt: null,
  maxUses: null,
  usedCount: 0,
  isActive: true,
};

describe("normalizeCode", () => {
  it("trims, folds case and drops spaces", () => {
    expect(normalizeCode("  eid 10 ")).toBe("EID10");
  });

  it("folds Arabic digits so a code typed on an Arabic keyboard still matches", () => {
    expect(normalizeCode("خصم٢٠٢٦")).toBe("خصم2026");
  });
});

describe("couponDiscount", () => {
  it("takes a percentage of the order", () => {
    expect(couponDiscount(base, 500)).toBe(50);
  });

  it("never takes more than the order", () => {
    expect(couponDiscount({ ...base, kind: "fixed", value: 75 }, 50)).toBe(50);
  });

  it("rounds to piastres", () => {
    expect(couponDiscount({ ...base, value: 12.5 }, 33.33)).toBe(4.17);
  });

  it("treats a negative order or value as nothing", () => {
    expect(couponDiscount(base, -10)).toBe(0);
    expect(couponDiscount({ ...base, value: -5 }, 100)).toBe(0);
  });

  it("caps a percent above 100", () => {
    expect(couponDiscount({ ...base, value: 140 }, 200)).toBe(200);
  });
});

describe("remainingUses", () => {
  it("is null when the coupon has no limit", () => {
    expect(remainingUses(base)).toBeNull();
  });

  it("counts down and stops at zero", () => {
    expect(remainingUses({ ...base, maxUses: 3, usedCount: 1 })).toBe(2);
    expect(remainingUses({ ...base, maxUses: 3, usedCount: 9 })).toBe(0);
  });
});

describe("couponError", () => {
  const today = "2026-12-09";

  it("passes a usable coupon", () => {
    expect(couponError(base, 500, today)).toBeNull();
  });

  it("refuses an inactive coupon", () => {
    expect(couponError({ ...base, isActive: false }, 500, today)).toBe("الكود غير مفعل.");
  });

  it("refuses before its start day and after its end day, and allows both boundary days", () => {
    expect(couponError({ ...base, startsAt: "2026-12-10" }, 500, today)).toBe("الكود لسه مش ساري.");
    expect(couponError({ ...base, endsAt: "2026-12-08" }, 500, today)).toBe("الكود انتهت صلاحيته.");
    expect(couponError({ ...base, startsAt: "2026-12-09", endsAt: "2026-12-09" }, 500, today)).toBeNull();
  });

  it("refuses when the uses are spent", () => {
    expect(couponError({ ...base, maxUses: 2, usedCount: 2 }, 500, today)).toBe("الكود خلص عدد مرات الاستخدام.");
  });

  it("refuses below the minimum order and shows the minimum in Arabic digits", () => {
    expect(couponError({ ...base, minTotal: 750 }, 500, today)).toBe(
      "الكود بيتطبق على طلبات من ٧٥٠ جنيه وأكتر.",
    );
    expect(couponError({ ...base, minTotal: 500 }, 500, today)).toBeNull();
  });

  it("refuses an empty order", () => {
    expect(couponError(base, 0, today)).toBe("مفيش طلب يتطبق عليه الكود.");
  });
});

describe("couponTakesNothing", () => {
  it("is true for a fixed coupon larger than nothing but on a zero order", () => {
    expect(couponTakesNothing({ ...base, kind: "fixed", value: 0 }, 500)).toBe(true);
    expect(couponTakesNothing(base, 500)).toBe(false);
  });
});
