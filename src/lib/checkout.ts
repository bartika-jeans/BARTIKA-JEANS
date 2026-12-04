/**
 * Pure helpers for the online checkout: deposit math and delivery location.
 * Kept free of React/Supabase so they can be unit tested and reused by the POS.
 */

export type DeliveryLocation = {
  lat: number | null;
  lng: number | null;
  url: string | null;
};

export const NO_LOCATION: DeliveryLocation = { lat: null, lng: null, url: null };

/** Deposit = percentage of the order total, rounded to piasters. 0 percent or 0 total means no deposit. */
export function computeDeposit(total: number, percent: number, minimum = 0): number {
  const safeTotal = Number(total);
  const safePercent = Number(percent);
  const safeMinimum = Number(minimum);
  if (!Number.isFinite(safeTotal) || safeTotal <= 0) return 0;
  if (!Number.isFinite(safePercent) || safePercent <= 0) return 0;
  const pct = Math.min(safePercent, 100);
  const byPercent = Math.round(((safeTotal * pct) / 100) * 100) / 100;
  const floor = Number.isFinite(safeMinimum) && safeMinimum > 0 ? safeMinimum : 0;
  // The floor never asks for more than the order itself.
  return Math.min(safeTotal, Math.max(byPercent, floor));
}

/** Parses a coordinate coming from a form field. Returns null for empty or out-of-range values. */
export function parseCoordinate(value: unknown, limit: number): number | null {
  const text = typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
  if (!text) return null;
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || Math.abs(parsed) > limit) return null;
  return Math.round(parsed * 1e6) / 1e6;
}

/** Accepts only an https link, at most 400 chars (matches the database constraint). */
export function parseLocationUrl(value: unknown): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > 400) return null;
  if (!/^https:\/\/[^\s]+$/i.test(text)) return null;
  return text;
}

export function googleMapsLink(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${lat},${lng}`;
}

/**
 * Normalises what the customer gave us: a device location (lat/lng) and/or a pasted maps link.
 * A device location wins, and produces a maps link when the customer pasted none.
 */
export function normalizeDeliveryLocation(
  latRaw: unknown,
  lngRaw: unknown,
  urlRaw: unknown,
): DeliveryLocation {
  const lat = parseCoordinate(latRaw, 90);
  const lng = parseCoordinate(lngRaw, 180);
  const url = parseLocationUrl(urlRaw);
  if (lat !== null && lng !== null) {
    return { lat, lng, url: url ?? googleMapsLink(lat, lng) };
  }
  return { lat: null, lng: null, url };
}

export function hasLocation(location: DeliveryLocation): boolean {
  return location.url !== null || (location.lat !== null && location.lng !== null);
}

/** Arabic label for the deposit status stored on the order. */
export function depositStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "waiting":
      return "بانتظار تحويل العربون";
    case "submitted":
      return "تم إرسال بيانات التحويل - بانتظار التأكيد";
    case "confirmed":
      return "تم تأكيد العربون";
    default:
      return "لا يوجد عربون";
  }
}
