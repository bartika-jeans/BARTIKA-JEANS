/**
 * Coupon arithmetic, kept out of the screens for the same reason the layaway rules are: the till,
 * the app and the tests must give one answer. The database still refuses a bad coupon when the sale
 * is written; these functions say the same thing first, in Arabic, so the shop sees the reason.
 */

import { arabicDigits, latinDigits } from "./date-input";

export type CouponKind = "percent" | "fixed";

export type Coupon = {
  code: string;
  kind: CouponKind;
  /** Percent as 0..100 for `percent`, or the amount in pounds for `fixed`. */
  value: number;
  /** The smallest order the coupon is allowed on. */
  minTotal: number;
  /** ISO day (YYYY-MM-DD) the coupon starts and stops being usable, either may be empty. */
  startsAt?: string | null;
  endsAt?: string | null;
  /** How many times it may be used in total; null means no limit. */
  maxUses: number | null;
  usedCount: number;
  isActive: boolean;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (value: number | string | null | undefined) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/** What the customer types, as the shop stores it: trimmed, upper case, Arabic digits folded. */
export function normalizeCode(input: string): string {
  return latinDigits(String(input || ""))
    .trim()
    .replace(/\s+/g, "")
    .toUpperCase();
}

/** What the coupon takes off an order of `subtotal`. Never negative, never more than the order. */
export function couponDiscount(coupon: Coupon, subtotal: number): number {
  const total = Math.max(0, num(subtotal));
  const value = Math.max(0, num(coupon.value));
  const raw = coupon.kind === "percent" ? (total * Math.min(value, 100)) / 100 : value;
  return r2(Math.min(raw, total));
}

/** Uses left, or null when the coupon has no limit. */
export function remainingUses(coupon: Coupon): number | null {
  if (coupon.maxUses === null) return null;
  return Math.max(0, Math.trunc(num(coupon.maxUses)) - Math.trunc(num(coupon.usedCount)));
}

/**
 * The reasons a coupon cannot be used, in the words the screen shows. Null means it can be used.
 * `today` is an ISO day in Cairo time, so the answer does not depend on the server's clock zone.
 */
export function couponError(coupon: Coupon, subtotal: number, today: string): string | null {
  if (!coupon.isActive) return "الكود غير مفعل.";
  if (coupon.startsAt && today < coupon.startsAt) return "الكود لسه مش ساري.";
  if (coupon.endsAt && today > coupon.endsAt) return "الكود انتهت صلاحيته.";
  const left = remainingUses(coupon);
  if (left !== null && left <= 0) return "الكود خلص عدد مرات الاستخدام.";
  const total = num(subtotal);
  if (total <= 0) return "مفيش طلب يتطبق عليه الكود.";
  if (total < num(coupon.minTotal)) {
    return `الكود بيتطبق على طلبات من ${arabicDigits(String(num(coupon.minTotal)))} جنيه وأكتر.`;
  }
  return null;
}

/** Whether the coupon takes nothing off this order, which the till should say instead of accepting it. */
export function couponTakesNothing(coupon: Coupon, subtotal: number): boolean {
  return couponDiscount(coupon, subtotal) <= 0;
}
