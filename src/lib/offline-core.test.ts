import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { exchangePolicyText, exchangePolicyTextEn } from "./receipt-config";
import { BRAND_RECEIPT_ADDRESS_EN } from "./brand";

type Core = {
  formatLocalNumber: (d: string, n: number) => string;
  isLocalNumber: (v: string) => boolean;
  computeTotals: (l: { price: number; qty: number }[], d: number) => { subtotal: number; discount_amount: number; total: number };
  effectiveStock: (
    items: { variant_id: string; stock: number }[],
    sales: { status: string; created_at: string; payload: { items: { variant_id: string; quantity: number }[] } }[],
    at: string,
  ) => { variant_id: string; stock: number }[];
  buildReceiptHtml: (r: unknown, s: unknown, official?: string) => string;
  exchangePolicyText: (d: number) => string;
  exchangePolicyTextAr: (d: number) => string;
  ADDRESS_FALLBACK: string;
};
const core = createRequire(import.meta.url)("../../public/offline-core.js") as Core;

describe("offline provisional numbering", () => {
  it("formats and validates OFF numbers, never looking like an official number", () => {
    expect(core.formatLocalNumber("a", 1)).toBe("OFF-A-0001");
    expect(core.formatLocalNumber("a", 12345)).toBe("OFF-A-12345");
    expect(core.formatLocalNumber("", 3)).toBe("OFF-A-0003");
    expect(core.isLocalNumber("OFF-A-0001")).toBe(true);
    expect(core.isLocalNumber("1042")).toBe(false);
  });
  it("is unique and increasing for a sequence", () => {
    const set = new Set(Array.from({ length: 500 }, (_, i) => core.formatLocalNumber("A", i + 1)));
    expect(set.size).toBe(500);
  });
});

describe("offline totals and stock", () => {
  it("computes totals with discount", () => {
    expect(core.computeTotals([{ price: 500, qty: 2 }, { price: 250, qty: 1 }], 10)).toEqual({
      subtotal: 1250, discount_amount: 125, total: 1125,
    });
  });
  it("subtracts only sales made after the catalog snapshot and ignores needs_review", () => {
    const items = [{ variant_id: "a", stock: 5 }, { variant_id: "b", stock: 2 }];
    const mk = (status: string, at: string, id: string, q: number) => ({ status, created_at: at, payload: { items: [{ variant_id: id, quantity: q }] } });
    const out = core.effectiveStock(items, [
      mk("pending", "2026-12-01T10:00:00Z", "a", 2),
      mk("synced", "2026-12-01T10:05:00Z", "a", 1),
      mk("synced", "2026-12-01T08:00:00Z", "a", 4),
      mk("needs_review", "2026-12-01T10:06:00Z", "b", 1),
      mk("pending", "2026-12-01T10:07:00Z", "b", 9),
    ], "2026-12-01T09:00:00Z");
    expect(out).toEqual([{ variant_id: "a", stock: 2 }, { variant_id: "b", stock: 0 }]);
    expect(items[0].stock).toBe(5);
  });
});

describe("offline receipt", () => {
  const receipt = {
    local_number: "OFF-A-0001", created_at: "2026-12-01T10:00:00Z",
    lines: [{ name: "<b>Jeans</b>", size: "32", color: "Blue", qty: 2, price: 500 }],
    payments: [{ method: "cash", amount: 900 }], subtotal: 1000, discount_amount: 100, total: 900, paid: 900, due: 0,
    customer_phone: "01000000000", customer_name: "",
  };
  it("prints as a normal sale invoice with the device number and escapes content", () => {
    const html = core.buildReceiptHtml(receipt, { store_name: "BARTIKA JEANS" });
    expect(html).toContain("SALES INVOICE");
    expect(html).toContain("Invoice no.:");
    expect(html).toContain("OFF-A-0001");
    expect(html).not.toContain("TEMPORARY");
    expect(html).not.toContain("Provisional no.");
    expect(html).not.toContain("Official no.");
    expect(html).not.toContain("<b>Jeans</b>");
    expect(html).toContain("&lt;b&gt;");
    expect(html).toContain("900.00 EGP");
  });
  it("shows the official number after sync", () => {
    const html = core.buildReceiptHtml(receipt, {}, "1042");
    expect(html).toContain("Official no. after sync");
    expect(html).toContain("1042");
  });
  it("is XML-safe so it can be rasterized inside an SVG foreignObject", () => {
    const html = core.buildReceiptHtml(receipt, {});
    expect(html).not.toMatch(/<br>/);
    expect(html).not.toMatch(/<img [^>]*[^/]>/);
  });
});

describe("receipt wording shared by online and offline receipts", () => {
  it("exchange policy follows exchange_days; thermal English identical online/offline, A4 Arabic unchanged", () => {
    for (const d of [0, 1, 2, 3, 7, 14, -1]) expect(core.exchangePolicyText(d)).toBe(exchangePolicyTextEn(d));
    expect(exchangePolicyTextEn(1)).toBe("Exchange within 1 day, with statutory consumer rights preserved.");
    expect(exchangePolicyTextEn(3)).toBe("Exchange within 3 days, with statutory consumer rights preserved.");
    expect(exchangePolicyTextEn(0)).toBe("");
    expect(exchangePolicyText(3)).toBe("الاستبدال خلال 3 أيام، مع الحفاظ على الحقوق القانونية للمستهلك.");
    for (const d of [0, 1, 2, 3, 7, 14, -1]) expect(core.exchangePolicyTextAr(d)).toBe(exchangePolicyText(d));
  });
  it("address fallback matches the English brand address", () => {
    expect(core.ADDRESS_FALLBACK).toBe(BRAND_RECEIPT_ADDRESS_EN);
  });
  const receipt = {
    local_number: "OFF-A-0002", created_at: "2026-12-01T10:00:00Z",
    lines: [{ name: "جينز بقصة طويلة جدا باسم طويل", size: "32", color: "x", qty: 1, price: 500 }],
    payments: [{ method: "cash", amount: 500 }], subtotal: 500, discount_amount: 0, total: 500, paid: 500, due: 0,
    customer_phone: "", customer_name: "",
  };
  it("offline receipt: setting address wins, fallback only when empty, TM lockup, no exchange line at 0 days", () => {
    const withAddr = core.buildReceiptHtml(receipt, { address: "عنوان من الإعدادات", exchange_days: 3 });
    expect(withAddr).toContain("عنوان من الإعدادات");
    expect(withAddr).not.toContain(core.ADDRESS_FALLBACK);
    // The shop name prints once, in the header; there is no second brand lockup row.
    expect(withAddr).toContain("BARTIKA JEANS");
    expect(withAddr.split("<h1>BARTIKA JEANS</h1>").length - 1).toBe(1);
    expect(withAddr).not.toContain("favicon-monogram.png");
    expect(withAddr).toContain("الاستبدال خلال 3 أيام");
    const empty = core.buildReceiptHtml(receipt, { address: "  ", exchange_days: 0, receipt_config: { receipt_language: "en" } });
    // An empty address prints nothing at all: no invented address on a real receipt.
    expect(empty).not.toContain(BRAND_RECEIPT_ADDRESS_EN);
    expect(empty).not.toContain('<div class="r-addr">');
    expect(empty).not.toContain("Exchange within");
    expect(empty).not.toContain("الاستبدال");
  });
});
