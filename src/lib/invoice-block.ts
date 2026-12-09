import { arabicDigits } from "./date-input";

/**
 * How much runway this till has left in its reserved invoice-number block. The till prints from
 * that block with no network, so the owner has to hear about it while there is still time to
 * connect, not on the sale that has no number left.
 */
export type BlockView = { device_code?: string; from_no: number; to_no: number; next_no: number };

export type BlockState = { remaining: number; level: "ok" | "low" | "empty"; message: string | null };

/** The till asks for the next block from this many numbers left, so the cashier never sees zero. */
export const LOW_BLOCK_THRESHOLD = 25;

export function blockState(block: BlockView | null, threshold: number = LOW_BLOCK_THRESHOLD): BlockState {
  if (!block) {
    return {
      remaining: 0,
      level: "empty",
      message: "مفيش أرقام فواتير محجوزة على الجهاز ده. اتصل بالنت وافتح شاشة البيع مرة واحدة عشان يُحجز بلوك جديد.",
    };
  }
  const remaining = Math.max(0, Math.floor(block.to_no) - Math.floor(block.next_no) + 1);
  if (remaining === 0) {
    return {
      remaining,
      level: "empty",
      message: "خلصت أرقام الفواتير المحجوزة على الجهاز. البيع بيتوقف لحد ما النت يرجع ويُحجز بلوك جديد تلقائيًا.",
    };
  }
  if (remaining <= threshold) {
    return {
      remaining,
      level: "low",
      message: `باقي ${arabicDigits(String(remaining))} رقم فاتورة محجوز على الجهاز. أول ما النت يرجع بيتحجز بلوك جديد تلقائيًا.`,
    };
  }
  return { remaining, level: "ok", message: null };
}
