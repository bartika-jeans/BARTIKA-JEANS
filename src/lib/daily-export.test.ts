import { describe, expect, it } from "vitest";
import { buildDayReport, type DbClient } from "./daily-export";
import { buildXlsx } from "./xlsx-writer";

type Row = Record<string, unknown>;

function fake(tables: Record<string, Row[]>): DbClient {
  const make = (rows: Row[]) => {
    let data = rows;
    let from = 0;
    let to = Infinity;
    const chain: Record<string, unknown> = {
      gte: (c: string, v: string) => ((data = data.filter((r) => String(r[c]) >= v)), chain),
      lt: (c: string, v: string) => ((data = data.filter((r) => String(r[c]) < v)), chain),
      gt: (c: string, v: number) => ((data = data.filter((r) => Number(r[c]) > v)), chain),
      in: (c: string, v: string[]) => ((data = data.filter((r) => v.includes(String(r[c])))), chain),
      order: () => chain,
      range: (a: number, b: number) => ((from = a), (to = b), chain),
      then: (ok: (v: unknown) => unknown) => ok({ data: data.slice(from, to + 1), error: null }),
    };
    return chain;
  };
  return { from: (t: string) => ({ select: () => make(tables[t] || []) }) } as unknown as DbClient;
}

describe("buildDayReport", () => {
  it("sums live sales, skips void, lists shortages and open supplier dues", async () => {
    const db = fake({
      sales: [
        { id: "s1", invoice_number: 1, created_at: "2026-12-01T10:00:00Z", status: "completed", total: 100, paid: 100, due: 0, discount_amount: 10, subtotal: 110, shipping_amount: 0 },
        { id: "s2", invoice_number: 2, created_at: "2026-12-01T11:00:00Z", status: "void", total: 999, paid: 999, due: 0, discount_amount: 0, subtotal: 999, shipping_amount: 0 },
        { id: "s3", invoice_number: 3, created_at: "2026-11-30T11:00:00Z", status: "completed", total: 50, paid: 50, due: 0, discount_amount: 0, subtotal: 50, shipping_amount: 0 },
      ],
      payments: [
        { sale_id: "s1", method: "cash", amount: 100, created_at: "2026-12-01T10:00:00Z" },
        { sale_id: "s2", method: "visa", amount: 999, created_at: "2026-12-01T11:00:00Z" },
      ],
      sale_items: [{ sale_id: "s1", product_name_snapshot: "جينز", barcode_snapshot: "1", quantity: 1, unit_price: 110, line_total: 110, discount_amount: 10 }],
      inventory: [{ variant_id: "v1", quantity: 0, reserved_quantity: 0 }, { variant_id: "v2", quantity: 50, reserved_quantity: 0 }],
      product_variants: [{ id: "v1", product_id: "p1", size: "32", color: "أزرق", barcode: "111" }, { id: "v2", product_id: "p1", size: "34", color: "أزرق", barcode: "222" }],
      products: [{ id: "p1", name: "جينز", sku: "J", sale_price: 500 }],
      purchase_invoices: [{ id: "pi1", created_at: "2026-11-01T00:00:00Z", invoice_reference: "A1", supplier_id: "su1", subtotal: 1000, paid: 400, due: 600, status: "received" }],
      suppliers: [{ id: "su1", name: "مورد", phone: "01", address: "" }],
    });
    const r = await buildDayReport(db, "2026-12-01");
    const get = (label: string) => r.summary.find((s) => s.label.startsWith(label))?.value;
    expect(get("عدد الفواتير")).toBe("1");
    expect(get("إجمالي المبيعات")).toBe(100); // real number, so the accountant can SUM it
    expect(get("مقبوضات كاش")).toBe(100);
    expect(get("مقبوضات فيزا")).toBe(0); // void sale payment excluded
    expect(r.sheets.find((s) => s.name === "الفواتير")?.rows).toHaveLength(2); // void is listed, not summed
    expect(r.sheets.find((s) => s.name === "النواقص")?.rows).toHaveLength(1);
    expect(r.sheets.find((s) => s.name === "مستحقات الموردين")?.rows[0]).toContain(600);
    const xlsx = buildXlsx(r.sheets);
    expect(xlsx.subarray(0, 2).toString()).toBe("PK");
  });
});
