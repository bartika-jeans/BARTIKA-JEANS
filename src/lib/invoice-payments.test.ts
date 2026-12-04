import { describe, expect, it } from "vitest";
import { mergeInvoicePayments, sumInvoicePayments } from "./invoice-payments";

describe("mergeInvoicePayments", () => {
  it("does not print a mirrored order payment twice", () => {
    const lines = mergeInvoicePayments(
      [{ method: "instapay", amount: 500, reference: "01210708572" }],
      [{ method: "instapay", amount: 500, reference: "01210708572" }],
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].source).toBe("sale");
    expect(sumInvoicePayments(lines)).toBe(500);
  });

  it("keeps a payment taken on the order after fulfilment", () => {
    const lines = mergeInvoicePayments(
      [{ method: "instapay", amount: 500, reference: "01210708572" }],
      [
        { method: "instapay", amount: 500, reference: "01210708572" },
        { method: "cash", amount: 150, reference: null },
      ],
    );
    expect(lines.map((l) => [l.method, l.amount, l.source])).toEqual([
      ["instapay", 500, "sale"],
      ["cash", 150, "order"],
    ]);
    expect(sumInvoicePayments(lines)).toBe(650);
  });

  it("matches repeated equal payments one for one", () => {
    const lines = mergeInvoicePayments(
      [
        { method: "cash", amount: 100, reference: null },
        { method: "cash", amount: 100, reference: null },
      ],
      [
        { method: "cash", amount: 100, reference: null },
        { method: "cash", amount: 100, reference: null },
        { method: "cash", amount: 100, reference: null },
      ],
    );
    expect(lines).toHaveLength(3);
    expect(sumInvoicePayments(lines)).toBe(300);
  });

  it("shows order payments when the sale has none (older fulfilled orders)", () => {
    const lines = mergeInvoicePayments([], [{ method: "visa", amount: 200, reference: "T-1" }]);
    expect(lines).toEqual([{ method: "visa", amount: 200, reference: "T-1", source: "order" }]);
  });
});
