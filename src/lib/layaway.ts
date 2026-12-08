/**
 * Layaway (التقسيط) arithmetic, kept out of the screens so the same answers come back on the till,
 * in the app and in a test.
 *
 * The database is still the last word: `guard_layaway_payment` refuses an overpayment, a payment
 * on a closed order and a deposit above the total. These functions say the same thing earlier, in
 * Arabic, before a round trip, so the shop sees the reason instead of a database error.
 */

export type LayawayStatus = "open" | "completed" | "cancelled";

export type Layaway = {
  total: number;
  paid: number;
  deposit: number;
  dueDate: string;
  status: LayawayStatus;
};

function num(value: number | string | null | undefined): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** What is still owed on the layaway. Never negative, even if a stale screen sends too much. */
export function remainingAmount(total: number | string, paid: number | string): number {
  return Math.max(0, Math.round((num(total) - num(paid)) * 100) / 100);
}

/** How the layaway reads today: paid off, still within its date, or past it. */
export function layawayState(layaway: Layaway, today: string): { kind: "paid" | "due" | "overdue"; daysLeft: number } {
  const remaining = remainingAmount(layaway.total, layaway.paid);
  const daysLeft = daysBetween(today, layaway.dueDate);
  if (remaining <= 0) return { kind: "paid", daysLeft };
  return { kind: daysLeft < 0 ? "overdue" : "due", daysLeft };
}

/** Whole days from `from` to `to`, both ISO days. Negative means `to` is already past. */
export function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.round((end - start) / 86_400_000);
}

/** The deposit rule, in the words the screen shows. */
export function depositError(total: number | string, deposit: number | string): string | null {
  const t = num(total);
  const d = num(deposit);
  if (t <= 0) return "إجمالي الطلب لازم يكون أكبر من صفر.";
  if (d < 0) return "العربون ميقدرش يكون بالسالب.";
  if (d > t) return "العربون أكبر من إجمالي الطلب.";
  return null;
}

/** The payment rule, mirroring the database guard so the screen refuses before the round trip. */
export function paymentError(layaway: Layaway, amount: number | string): string | null {
  if (layaway.status !== "open") return "الطلب مقفول، مش بيقبل دفعات جديدة.";
  const a = num(amount);
  if (a <= 0) return "الدفعة لازم تكون أكبر من صفر.";
  const remaining = remainingAmount(layaway.total, layaway.paid);
  if (remaining <= 0) return "الطلب مسدد بالكامل.";
  if (Math.round(a * 100) / 100 > remaining) return "الدفعة أكبر من الباقي على الطلب.";
  return null;
}

/** What has actually been paid, from the payment rows rather than a stored running total. */
export function paidTotal(payments: { amount: number | string }[]): number {
  return Math.round(payments.reduce((sum, payment) => sum + num(payment.amount), 0) * 100) / 100;
}

/** How much of the layaway is covered, for the bar on the screen. */
export function progressPercent(layaway: Layaway): number {
  const total = num(layaway.total);
  if (total <= 0) return 0;
  const paid = Math.min(num(layaway.paid), total);
  return Math.max(0, Math.min(100, Math.round((paid / total) * 100)));
}

/**
 * The handover is allowed only when nothing is owed and the layaway is still open. It is not a
 * button the screen may talk itself into: the action calls this and the database refuses a payment
 * on a closed order, so the same answer comes back from both sides.
 */
export function canComplete(layaway: Layaway): boolean {
  return layaway.status === "open" && remainingAmount(layaway.total, layaway.paid) === 0;
}
