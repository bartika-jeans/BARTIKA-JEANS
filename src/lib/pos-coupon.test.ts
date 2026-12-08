import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("a coupon at the till", () => {
  const pos = read("src/app/pos/pos-client.tsx");
  const actions = read("src/app/actions.ts");

  it("sends the code and never an amount", () => {
    expect(pos).toContain("coupon_code: coupon?.code,");
    expect(actions).toContain("p_coupon_code: parsed.data.coupon_code || undefined,");
    // The till must not compute or send a coupon discount of its own.
    expect(pos).not.toContain("coupon_discount:");
  });

  it("takes the discount from the database answer", () => {
    expect(pos).toContain('const result = await applyCoupon(couponCode, afterPercent);');
    expect(pos).toContain("const couponDiscount = coupon ? Math.min(coupon.discount, afterPercent) : 0;");
    expect(actions).toContain('supabase.rpc("validate_coupon"');
  });

  it("drops the coupon when the percentage discount changes the base", () => {
    expect(pos).toContain("الخصم اتغير، طبّق الكود تاني.");
  });

  it("prints the coupon on the receipt and on the invoice", () => {
    const receipt = read("src/lib/thermal-receipt.ts");
    expect(receipt).toContain("coupon: \"Coupon\",");
    expect(receipt).toContain("coupon: \"خصم الكود\",");
    expect(receipt).toContain("Number(receipt.coupon_discount || 0) > 0");
    // The invoice builds its totals through one tested function, so the coupon row cannot bind
    // to the subtotal or the net by accident.
    const invoice = read("src/app/invoices/[id]/page.tsx");
    expect(invoice).toContain("buildInvoiceTotals(sale, { showDiscount: cfg.show_discount })");
    expect(read("src/lib/invoice-totals.ts")).toContain('"خصم كود " + String(sale.coupon_code || "")');
  });

  it("carries the code through an offline sale so the sync keeps the discount", () => {
    expect(read("src/lib/offline-pos.ts")).toContain("coupon_code?: string;");
    expect(read("src/app/api/offline-sales/sync/route.ts")).toContain("p_coupon_code: parsed.data.coupon_code || undefined,");
  });
});

describe("the 80mm receipt", () => {
  it("prints the coupon row with its code and leaves it off a sale that had none", async () => {
    const { buildReceiptHtml } = await import("./thermal-receipt");
    const receipt = {
      local_number: "381",
      created_at: "2026-12-08T23:06:26.011542+00:00",
      lines: [{ name: "اميركان ايجيل جينز أزرق", code: "01", qty: 1, price: 650 }],
      payments: [{ method: "cash", amount: 585 }],
      subtotal: 650,
      discount_amount: 0,
      coupon_code: "TEST10",
      coupon_discount: 65,
      total: 585,
      paid: 585,
      due: 0,
    };
    const store = { store_name: "BARTIKA JEANS", store_name_ar: "بارتيكا جينز", receipt_config: { receipt_language: "ar" } };
    const withCoupon = buildReceiptHtml(receipt, store, "", { temporary: false });
    expect(withCoupon).toContain("خصم الكود TEST10");
    expect(withCoupon).toContain("٥٨٥");
    const withoutCoupon = buildReceiptHtml(
      { ...receipt, coupon_code: undefined, coupon_discount: 0 },
      store,
      "",
      { temporary: false },
    );
    expect(withoutCoupon).not.toContain("خصم الكود");
  });

  it("says nothing on the till when the offline queue is empty", () => {
    const till = readFileSync(join(process.cwd(), "src/app/pos/pos-client.tsx"), "utf8");
    expect(till).toContain('(await listOfflineSales()).filter((record) => record.status === "pending")');
    expect(till).toContain("if (records.length > 0) {");
  });
});

describe("the invoice print button", () => {
  it("says طباعة الفاتورة and uses the page's own primary green", () => {
    const button = read("src/app/invoices/[id]/print-button.tsx");
    expect(button).toContain("طباعة الفاتورة");
    expect(button).not.toContain("طباعة إيصال 80mm");
    expect(button).toContain('className="btn btn-primary text-sm"');
    expect(button).not.toContain("btn-gold");
  });
});

describe("the daily Excel", () => {
  it("keeps the exchange lines beside the netted stock row", () => {
    const exporter = read("src/lib/daily-export.ts");
    expect(exporter).toContain('name: "بنود الاستبدال"');
    expect(exporter).toContain('await read(db, "exchange_items"');
    expect(exporter).toContain('"القطعة المرتجعة", "البديل", "العدد"');
  });
});
