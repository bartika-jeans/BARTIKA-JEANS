/**
 * One place for payment method names. The invoice used to fall through to "فيزا" for anything
 * that was not cash or InstaPay, which printed store credit and points as if they were card
 * payments. Every screen that shows how an invoice was paid reads its label from here.
 */
export const paymentMethodLabels: Record<string, string> = {
  cash: "كاش",
  instapay: "InstaPay",
  visa: "فيزا",
  store_credit: "رصيد المتجر",
  loyalty_points: "نقاط ولاء",
};

/** Arabic name for a payment method, falling back to the raw value rather than a wrong one. */
export function paymentMethodLabel(method: string): string {
  return paymentMethodLabels[method] || method;
}
