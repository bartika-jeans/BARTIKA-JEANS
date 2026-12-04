import { describe, expect, it } from "vitest";
import { invoiceTitle } from "./invoice-title";

describe("invoiceTitle", () => {
  it("a cashier sale is a sale invoice", () => {
    expect(invoiceTitle({ fromOnlineOrder: false })).toBe("فاتورة بيع");
  });
  it("an online delivery is a delivery invoice", () => {
    expect(invoiceTitle({ fromOnlineOrder: true, deliveryMethod: "delivery" })).toBe("فاتورة توصيل");
  });
  it("an online order collected from the branch is an order-and-pickup invoice", () => {
    expect(invoiceTitle({ fromOnlineOrder: true, deliveryMethod: "pickup" })).toBe("فاتورة طلب واستلام");
  });
  it("treats a missing method as pickup, and a cashier sale never reads as an online type", () => {
    expect(invoiceTitle({ fromOnlineOrder: true, deliveryMethod: null })).toBe("فاتورة طلب واستلام");
    expect(invoiceTitle({ fromOnlineOrder: false, deliveryMethod: "delivery" })).toBe("فاتورة بيع");
  });
});
