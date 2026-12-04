import { describe, expect, it } from "vitest";
import { decideCustomerWrite, decideProductWrite, decideStockWrite } from "./offline-writes";

describe("decideCustomerWrite", () => {
  const wanted = { name: "أحمد علي", phone: "01000000000" };

  it("inserts when the phone is new", () => {
    expect(decideCustomerWrite(wanted, null)).toEqual({ action: "insert" });
  });

  it("never overwrites a real name with a different one", () => {
    expect(decideCustomerWrite(wanted, { id: "c1", name: "محمد سيد" })).toEqual({
      action: "conflict",
      existing_name: "محمد سيد",
    });
  });

  it("fills in the placeholder name create_sale writes for a phone-only customer", () => {
    expect(decideCustomerWrite(wanted, { id: "c1", name: "عميل" })).toEqual({
      action: "update_name",
      customer_id: "c1",
    });
    expect(decideCustomerWrite(wanted, { id: "c2", name: null })).toEqual({
      action: "update_name",
      customer_id: "c2",
    });
  });

  it("treats the same name as the same customer, not a conflict", () => {
    expect(decideCustomerWrite(wanted, { id: "c3", name: " أحمد علي " })).toEqual({
      action: "update_name",
      customer_id: "c3",
    });
  });
});

describe("decideStockWrite", () => {
  it("settles an applied change", () => {
    expect(decideStockWrite({ status: "applied", quantity: 7 })).toEqual({ status: "synced", note: "تم تعديل المخزون" });
  });

  it("treats a replay as done, not as a second change", () => {
    expect(decideStockWrite({ status: "duplicate", quantity: 7 }).status).toBe("synced");
  });

  it("flags a conflict with the quantity that is actually on the server", () => {
    const result = decideStockWrite({ status: "conflict", current_quantity: 12 });
    expect(result.status).toBe("conflict");
    expect(result.note).toContain("12");
  });

  it("reports a failure with the server message", () => {
    expect(decideStockWrite({ error: "الكمية بعد التعديل لا يمكن أن تكون أقل من صفر" })).toEqual({
      status: "failed",
      note: "الكمية بعد التعديل لا يمكن أن تكون أقل من صفر",
    });
  });
});

describe("decideProductWrite", () => {
  it("settles an applied product", () => {
    expect(decideProductWrite({ status: "applied" })).toEqual({ status: "synced", note: "تم على السيرفر" });
  });

  it("treats a replay as done", () => {
    expect(decideProductWrite({ status: "duplicate" }).status).toBe("synced");
  });

  it("names the product that already owns the barcode", () => {
    const result = decideProductWrite({ status: "conflict", reason: "barcode", existing: "جينز سليم" });
    expect(result.status).toBe("conflict");
    expect(result.note).toContain("جينز سليم");
  });

  it("shows the current price when the price moved", () => {
    const result = decideProductWrite({ status: "conflict", reason: "price", current_price: 600 });
    expect(result.status).toBe("conflict");
    expect(result.note).toContain("600");
  });
});
