/**
 * The invoice title follows what the sale actually was, not one fixed word.
 * A plain cashier sale is a sale invoice, an online delivery is a delivery invoice, and an
 * online order collected from the branch is an order-and-pickup invoice. The shop can reword
 * these later; every printed and on-screen copy reads from here.
 */
export type InvoiceKind = "sale" | "delivery" | "pickup";

export const INVOICE_TITLES: Record<InvoiceKind, string> = {
  sale: "فاتورة بيع",
  delivery: "فاتورة توصيل",
  pickup: "فاتورة طلب واستلام",
};

export function invoiceKind(input: {
  fromOnlineOrder: boolean;
  deliveryMethod?: string | null;
}): InvoiceKind {
  if (!input.fromOnlineOrder) return "sale";
  return String(input.deliveryMethod || "").toLowerCase() === "delivery" ? "delivery" : "pickup";
}

export function invoiceTitle(input: {
  fromOnlineOrder: boolean;
  deliveryMethod?: string | null;
}): string {
  return INVOICE_TITLES[invoiceKind(input)];
}
