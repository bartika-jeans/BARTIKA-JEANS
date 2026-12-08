import { describe, expect, it } from "vitest";
import { buildInvoiceTotals } from "./invoice-totals";

const couponSale = {
  subtotal: "650.00",
  discount_amount: "0.00",
  coupon_code: "TEST10",
  coupon_discount: "65.00",
  shipping_amount: "0.00",
  total: "585.00",
};

describe("the invoice totals block", () => {
  it("prints the coupon's own amount, not the subtotal and not the net", () => {
    const rows = buildInvoiceTotals(couponSale);
    const coupon = rows.find((row) => row.key === "coupon");
    expect(coupon?.amount).toBe(65);
    expect(coupon?.amount).not.toBe(650);
    expect(coupon?.amount).not.toBe(585);
    expect(coupon?.label).toBe("خصم كود TEST10");
    expect(rows.find((row) => row.key === "subtotal")?.amount).toBe(650);
    expect(rows.find((row) => row.key === "net")?.amount).toBe(585);
  });

  it("keeps the rows in the order a reader checks them", () => {
    expect(buildInvoiceTotals(couponSale).map((row) => row.key)).toEqual([
      "subtotal",
      "discount",
      "coupon",
      "net",
    ]);
  });

  it("has no coupon row on a sale that had no code", () => {
    const rows = buildInvoiceTotals({ ...couponSale, coupon_code: null, coupon_discount: "0.00", total: "650.00" });
    expect(rows.some((row) => row.key === "coupon")).toBe(false);
    expect(rows.find((row) => row.key === "net")?.amount).toBe(650);
  });

  it("hides the discount row when the store turns it off, and shows shipping when it is charged", () => {
    const rows = buildInvoiceTotals({ ...couponSale, shipping_amount: "50.00" }, { showDiscount: false });
    expect(rows.some((row) => row.key === "discount")).toBe(false);
    expect(rows.find((row) => row.key === "shipping")?.amount).toBe(50);
  });
});
