/**
 * The totals block on the invoice, as data so the binding is testable.
 *
 * The coupon row must print the coupon's own amount off, never the subtotal it was taken from
 * and never the net total: at this size «٦٥٫٠٠» and «٦٥٠٫٠٠» are one small dot apart, so the
 * row is built here once and asserted in invoice-totals.test.ts.
 */
export type InvoiceTotalKey = "subtotal" | "discount" | "coupon" | "shipping" | "net";

export type InvoiceTotalRow = {
  key: InvoiceTotalKey;
  label: string;
  amount: number;
};

export type InvoiceTotalsSale = {
  subtotal: number | string | null;
  discount_amount: number | string | null;
  coupon_code?: string | null;
  coupon_discount?: number | string | null;
  shipping_amount?: number | string | null;
  total: number | string | null;
};

const num = (value: number | string | null | undefined) => Number(value) || 0;

export function buildInvoiceTotals(
  sale: InvoiceTotalsSale,
  options: { showDiscount?: boolean } = {},
): InvoiceTotalRow[] {
  const rows: InvoiceTotalRow[] = [
    { key: "subtotal", label: "الإجمالي قبل الخصم", amount: num(sale.subtotal) },
  ];
  if (options.showDiscount !== false) {
    rows.push({ key: "discount", label: "الخصم", amount: num(sale.discount_amount) });
  }
  const coupon = num(sale.coupon_discount);
  if (coupon > 0) {
    rows.push({ key: "coupon", label: "خصم كود " + String(sale.coupon_code || ""), amount: coupon });
  }
  if (num(sale.shipping_amount) > 0) {
    rows.push({ key: "shipping", label: "الشحن", amount: num(sale.shipping_amount) });
  }
  rows.push({ key: "net", label: "الصافي", amount: num(sale.total) });
  return rows;
}
