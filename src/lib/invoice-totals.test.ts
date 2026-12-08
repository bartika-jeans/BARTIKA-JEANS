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

import { splitLayawayDeposits } from "./invoice-payments";

describe("layaway deposits on the invoice", () => {
  it("separates money taken before the invoice and totals it", () => {
    const { deposits, depositTotal, others } = splitLayawayDeposits([
      { method: "cash", amount: 200, layaway_id: "l1" },
      { method: "cash", amount: 100, layaway_id: "l1" },
      { method: "cash", amount: 350 },
    ]);
    expect(deposits).toHaveLength(2);
    expect(depositTotal).toBe(300);
    expect(others).toHaveLength(1);
    expect(others[0].amount).toBe(350);
  });

  it("has nothing to separate on an ordinary sale", () => {
    const { depositTotal, others } = splitLayawayDeposits([{ method: "visa", amount: 500 }]);
    expect(depositTotal).toBe(0);
    expect(others).toHaveLength(1);
  });
});
