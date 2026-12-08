/**
 * An invoice must show each payment once.
 *
 * Fulfilling an online order copies the order's payments into the sale's payment ledger, so
 * printing the sale payments and the order payments side by side counted the same money twice
 * (an InstaPay deposit of 500 appeared twice on invoice 1).
 *
 * The sale ledger wins. An order payment is added only when the sale ledger has no matching
 * line, which keeps a payment collected on the order after fulfilment visible on the invoice.
 */
export type InvoicePayment = {
  method: string;
  amount: number;
  reference?: string | null;
};

export type InvoicePaymentLine = InvoicePayment & { source: "sale" | "order" };

function keyOf(payment: InvoicePayment): string {
  const reference = String(payment.reference ?? "").trim().toLowerCase();
  return `${String(payment.method ?? "").toLowerCase()}|${(Number(payment.amount) || 0).toFixed(2)}|${reference}`;
}

export function mergeInvoicePayments(
  salePayments: InvoicePayment[],
  orderPayments: InvoicePayment[],
): InvoicePaymentLine[] {
  const unmatched = new Map<string, number>();
  for (const payment of salePayments) {
    const key = keyOf(payment);
    unmatched.set(key, (unmatched.get(key) || 0) + 1);
  }

  const fromOrder: InvoicePaymentLine[] = [];
  for (const payment of orderPayments) {
    const key = keyOf(payment);
    const remaining = unmatched.get(key) || 0;
    if (remaining > 0) {
      unmatched.set(key, remaining - 1);
      continue;
    }
    fromOrder.push({ ...payment, source: "order" });
  }

  return [
    ...salePayments.map((payment) => ({ ...payment, source: "sale" as const })),
    ...fromOrder,
  ];
}

/** The total the invoice prints as "المدفوع": the sum of the lines it shows. */
export function sumInvoicePayments(lines: InvoicePaymentLine[]): number {
  return Math.round(lines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0) * 100) / 100;
}

/**
 * Money taken before the invoice existed. A layaway's deposits are copied into the sale's payment
 * ledger at handover, so the invoice must print them as «محصّلة مقدماً» rather than as a plain
 * cash line taken today: the customer paid that money weeks ago.
 */
export type LayawayPayment = InvoicePayment & { layaway_id?: string | null };

export function splitLayawayDeposits<T extends LayawayPayment>(payments: T[]): {
  deposits: T[];
  depositTotal: number;
  others: T[];
} {
  const deposits = payments.filter((payment) => Boolean(payment.layaway_id));
  return {
    deposits,
    depositTotal: deposits.reduce((total, payment) => total + (Number(payment.amount) || 0), 0),
    others: payments.filter((payment) => !payment.layaway_id),
  };
}
