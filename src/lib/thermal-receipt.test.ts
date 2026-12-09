import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { buildReceiptHtml, RECEIPT_CSS, RECEIPT_WIDTH_PX } from "./thermal-receipt";

type Core = {
  buildReceiptHtml: (r: unknown, s: unknown, official?: string, opts?: unknown) => string;
  RECEIPT_CSS: string;
  RECEIPT_WIDTH_PX: number;
};
const core = createRequire(import.meta.url)("../../public/offline-core.js") as Core;

const qrSvg =
  '<svg height="84" width="84" viewBox="0 0 29 29"><path fill="#000" d="M0 0h4v4H0z"/></svg>';

const offlineReceipt = {
  local_number: "OFF-A-0007",
  created_at: "2026-12-01T10:30:00Z",
  lines: [
    { name: "جينز رجالي سليم", size: "32", color: "أزرق غامق", qty: 2, price: 500 },
    { name: "T-Shirt <Oversized>", qty: 1, price: 250.5, discount: 25 },
  ],
  payments: [
    { method: "cash", amount: 900 },
    { method: "instapay", amount: 325.5, reference: "REF-123" },
    { method: "visa", amount: 100, refund: true },
  ],
  subtotal: 1250.5,
  discount_amount: 25,
  total: 1225.5,
  paid: 1225.5,
  due: 0,
  customer_phone: "01000000000",
  customer_name: "محمد أحمد",
};

const fullStore = {
  store_name: "BARTIKA JEANS",
  phone: "01000000000",
  address: "محرم بك، شارع الحديني",
  exchange_days: 3,
  receipt_config: {
    show_logo: true,
    show_store_name: true,
    show_store_phone: true,
    show_store_address: true,
    show_customer: true,
    show_seller: true,
    show_discount: true,
    show_payment_methods: true,
    show_exchange_policy: true,
    show_qr: true,
    show_location_qr: true,
    receipt_language: "en",
    footer_text: "",
    extra_note: "Keep the receipt for exchange.",
  },
  qr_links_svg: qrSvg,
  qr_map_svg: qrSvg,
};

describe("thermal receipt: offline-core.js and src/lib/thermal-receipt.ts stay identical", () => {
  it("produce the same HTML for a temporary offline receipt", () => {
    const a = core.buildReceiptHtml(offlineReceipt, fullStore, "1042");
    const b = buildReceiptHtml(offlineReceipt, fullStore, "1042");
    expect(b).toBe(a);
  });
  it("produce the same HTML for an official online invoice", () => {
    const opts = { temporary: false, title: "SALES INVOICE", seller: "Mahmoud", shipping_amount: 30, status: "posted" };
    const a = core.buildReceiptHtml(offlineReceipt, fullStore, "", opts);
    const b = buildReceiptHtml(offlineReceipt, fullStore, "", opts);
    expect(b).toBe(a);
  });
  it("produce the same HTML with defaults and no store data", () => {
    const a = core.buildReceiptHtml(offlineReceipt, {});
    const b = buildReceiptHtml(offlineReceipt, {});
    expect(b).toBe(a);
  });
  it("share the same print CSS and width", () => {
    expect(RECEIPT_CSS).toBe(core.RECEIPT_CSS);
    expect(RECEIPT_WIDTH_PX).toBe(core.RECEIPT_WIDTH_PX);
  });
});

describe("thermal receipt content", () => {
  it("is English with Latin digits, EGP currency and the exchange policy", () => {
    const html = buildReceiptHtml(offlineReceipt, fullStore, "1042");
    expect(html).toContain("SALES INVOICE");
    expect(html).toContain("Invoice no.:");
    expect(html).not.toContain("TEMPORARY");
    expect(html).toContain("Qty: 2 × \u2066500.00 EGP\u2069");
    expect(html).toContain("Subtotal");
    expect(html).toContain("TOTAL");
    expect(html).toContain("\u20661,225.50 EGP\u2069");
    // Exchange policy and thank-you are always Arabic (shop request), even on the English receipt
    expect(html).toContain("الاستبدال خلال 3 أيام، مع الحفاظ على الحقوق القانونية للمستهلك.");
    expect(html).toContain("<th>Cash</th><td>\u2066900.00 EGP\u2069</td>");
    expect(html).toContain("<th>Refund Visa</th><td>−\u2066100.00 EGP\u2069</td>");
    // QR captions are Arabic in both languages (shop request)
    expect(html).toContain("امسح الكود لمتابعة BARTIKA");
    expect(html).toContain("امسح الكود لفتح موقع المحل على الخريطة");
    // Arabic data survives as escaped text (the rasterized image prints it correctly)
    expect(html).toContain("محمد أحمد");
    expect(html).toContain("جينز رجالي سليم");
    expect(html).not.toContain("<Oversized>");
  });
  it("keeps the Settings address and adds the SVG namespace to QR markup", () => {
    const html = buildReceiptHtml(offlineReceipt, fullStore, "");
    expect(html).toContain("محرم بك، شارع الحديني");
    expect(html).toContain('<svg xmlns="http://www.w3.org/2000/svg" height="118"');
  });
  it("shows invoice number, cashier, delivery and VOID for official invoices", () => {
    const html = buildReceiptHtml(offlineReceipt, fullStore, "", {
      temporary: false,
      title: "SALES INVOICE",
      seller: "Mahmoud",
      shipping_amount: 30,
      status: "void",
    });
    expect(html).toContain("SALES INVOICE");
    expect(html).toContain("Invoice no.:");
    expect(html).toContain("VOID");
    // Fields now sit in their own boxed table cells.
    expect(html).toContain("<th>Cashier:</th><td>Mahmoud</td>");
    expect(html).toContain("Delivery");
  });
});

describe("thermal receipt Arabic (default language)", () => {
  it("is RTL Arabic with EGP amounts, Arabic labels, policy and footer", () => {
    const html = buildReceiptHtml(offlineReceipt, fullStore, "1042", { temporary: true });
    const arabicStore = { ...fullStore, receipt_config: { ...fullStore.receipt_config, receipt_language: "ar" } };
    const ar = buildReceiptHtml(offlineReceipt, arabicStore, "1042");
    expect(ar).toMatch(/^<div dir="rtl">/);
    expect(ar).toContain("فاتورة بيع");
    expect(ar).toContain("رقم الفاتورة:");
    expect(ar).not.toContain("مؤقتة");
    expect(ar).toContain("الكمية: 2 × \u2066500.00 EGP\u2069");
    expect(ar).toContain("الإجمالي قبل الخصم");
    expect(ar).toContain("الصافي");
    expect(ar).toContain("\u20661,225.50 EGP\u2069");
    expect(ar).toContain("<th>نقدي</th><td>\u2066900.00 EGP\u2069</td>");
    expect(ar).toContain("<th>مرتجع فيزا</th><td>−\u2066100.00 EGP\u2069</td>");
    expect(ar).toContain("الاستبدال خلال 3 أيام");
    expect(ar).toContain("شكرًا لزيارتكم BARTIKA JEANS");
    expect(ar).toContain("امسح الكود لمتابعة BARTIKA");
    // default (missing receipt_language) is English with the Arabic policy and footer
    const dflt = buildReceiptHtml(offlineReceipt, { ...fullStore, receipt_config: { show_logo: true } }, "");
    expect(dflt).not.toMatch(/^<div dir="rtl">/);
    expect(dflt).toContain("SALES INVOICE");
    expect(dflt).toContain("الاستبدال خلال 3 أيام");
    expect(dflt).toContain("شكرًا لزيارتكم");
    // offline twin stays identical in Arabic
    expect(core.buildReceiptHtml(offlineReceipt, arabicStore, "1042")).toBe(ar);
    void html;
  });
});

describe("thermal receipt totals add up", () => {
  // An order-shaped sale: the sale stores item subtotal without shipping, and the total includes it
  // (migration 0043: sales.total = subtotal + shipping - discount). The receipt must print those
  // stored numbers faithfully, so subtotal - discount + delivery equals the printed total.
  const orderReceipt = { ...offlineReceipt, subtotal: 2320, discount_amount: 232, total: 2113, paid: 2113, due: 0 };
  const opts = { temporary: false, title: "SALES INVOICE", shipping_amount: 25, status: "posted" };

  it("prints subtotal, discount, delivery and the total that already includes delivery", () => {
    const html = buildReceiptHtml(orderReceipt, fullStore, "", opts);
    expect(html).toContain("<th>Subtotal</th><td>\u20662,320.00 EGP\u2069</td>");
    expect(html).toContain("<th>Discount</th><td>\u2066232.00 EGP\u2069</td>");
    expect(html).toContain("<th>Delivery</th><td>\u206625.00 EGP\u2069</td>");
    expect(html).toContain("<b>\u20662,113.00 EGP\u2069</b>");
    expect(orderReceipt.subtotal - orderReceipt.discount_amount + 25).toBe(orderReceipt.total);
  });
});

describe("payment method names on paper", () => {
  // Store credit and loyalty points are real ways to pay at this till since the loyalty release.
  // The receipt used to fall through to the raw database key, so a customer's paper said
  // "store_credit". Both the server receipt and the offline till must print the shop's Arabic name.
  const receipt = {
    ...offlineReceipt,
    payments: [
      { method: "store_credit", amount: 400 },
      { method: "loyalty_points", amount: 100 },
    ],
  };
  const store = {
    ...fullStore,
    receipt_config: { ...fullStore.receipt_config, receipt_language: "ar", show_payment_methods: true },
  };
  const opts = { temporary: false, title: "فاتورة بيع", status: "posted" };

  it("prints the Arabic name for store credit and loyalty points, never the raw key", () => {
    const html = buildReceiptHtml(receipt, store, "", opts);
    expect(html).toContain("رصيد المتجر");
    expect(html).toContain("نقاط ولاء");
    expect(html).not.toContain("store_credit");
    expect(html).not.toContain("loyalty_points");
  });

  it("prints the same names on the offline till", () => {
    const html = core.buildReceiptHtml(receipt, store, "", opts);
    expect(html).toContain("رصيد المتجر");
    expect(html).toContain("نقاط ولاء");
    expect(html).not.toContain("store_credit");
  });
});
