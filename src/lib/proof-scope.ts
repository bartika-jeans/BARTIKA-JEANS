// How far back a counter token may read a customer's deposit receipt.
//
// This shop has one store, so a per-store filter on the order would compare a column with itself.
// The time window is the part that actually narrows what a device token reaches: a receipt older
// than this is opened from the order's page on the website by an admin, not from a counter.
export const PROOF_WINDOW_DAYS = 90;
export const PROOF_WINDOW_MS = PROOF_WINDOW_DAYS * 24 * 60 * 60 * 1000;

export type ProofScope = { allowed: true } | { allowed: false; status: number; message: string };

export function proofScopeForDevice(orderCreatedAt: string | null | undefined, now = Date.now()): ProofScope {
  const created = orderCreatedAt ? new Date(orderCreatedAt).getTime() : 0;
  if (!created || Number.isNaN(created)) {
    return { allowed: false, status: 404, message: "مفيش صورة إيصال محفوظة للطلب ده" };
  }
  if (now - created > PROOF_WINDOW_MS) {
    return { allowed: false, status: 410, message: "الإيصال ده أقدم من ٩٠ يوم. افتحه من صفحة الطلب على الموقع." };
  }
  return { allowed: true };
}
