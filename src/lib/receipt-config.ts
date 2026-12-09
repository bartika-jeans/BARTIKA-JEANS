import { z } from "zod";

/** Public storefront base URL. The one value to change when the shop moves to a new domain. */
export const PUBLIC_SITE_BASE = (process.env.NEXT_PUBLIC_SITE_URL || "https://bartika-jeans.vercel.app").replace(/\/+$/, "");

/** Absolute URL on the public storefront (receipt QRs, redirects, share links). */
export function publicUrl(path: string): string {
  return `${PUBLIC_SITE_BASE}${path.startsWith("/") ? path : `/${path}`}`;
}


/**
 * The base the page was actually served on, used when NEXT_PUBLIC_SITE_URL is unset.
 * A fresh copy with no env used to send customers a http://localhost:3000 link from every
 * WhatsApp button; the served host is a better answer than localhost, and the env stays the
 * override for deployments where the public address differs from the one the app sees.
 */
export async function siteBaseUrl(): Promise<string> {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/+$/, "");
  if (configured) return configured;
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    const host = h.get("x-forwarded-host") || h.get("host");
    if (host) {
      const proto =
        h.get("x-forwarded-proto") ||
        (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
      return `${proto}://${host}`;
    }
  } catch {
    // not inside a request (build-time render, script): fall back below
  }
  return PUBLIC_SITE_BASE;
}

/** Absolute URL on the storefront, request-aware. Prefer this over publicUrl() in pages. */
export async function publicSiteUrl(path: string): Promise<string> {
  const base = await siteBaseUrl();
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Bartika store location (shared by the owner), opens in Google Maps. */
export const STORE_MAP_URL = "https://www.google.com/maps/search/?api=1&query=31.190217,29.910477";

/** Every element of the customer receipt/invoice the admin can control. */
export const receiptConfigSchema = z.object({
  show_logo: z.boolean(),
  show_store_name: z.boolean(),
  show_store_phone: z.boolean(),
  show_store_address: z.boolean(),
  show_customer: z.boolean(),
  show_seller: z.boolean(),
  show_barcode_column: z.boolean(),
  show_discount: z.boolean(),
  show_payment_methods: z.boolean(),
  show_exchange_policy: z.boolean(),
  show_qr: z.boolean(),
  show_location_qr: z.boolean(),
  location_url: z.string().trim().max(300).refine((v) => v === "" || v.startsWith("https://"), "https only"),
  /** The shop prints on 80mm rolls only. Older stored values are normalised to "80" on read. */
  paper_width: z.unknown().transform(() => "80" as const),
  /** Thermal receipt language: Arabic by default; both print as images so Arabic renders fine. */
  receipt_language: z.enum(["ar", "en"]),
  title: z.string().trim().max(60),
  footer_text: z.string().trim().max(300),
  extra_note: z.string().trim().max(300),
});

export type ReceiptConfig = z.infer<typeof receiptConfigSchema>;

export const DEFAULT_RECEIPT_CONFIG: ReceiptConfig = {
  show_logo: true,
  show_store_name: true,
  show_store_phone: true,
  show_store_address: true,
  show_customer: true,
  show_seller: false,
  show_barcode_column: true,
  show_discount: true,
  show_payment_methods: false,
  show_exchange_policy: true,
  show_qr: true,
  show_location_qr: true,
  location_url: STORE_MAP_URL,
  paper_width: "80",
  receipt_language: "en",
  title: "فاتورة بيع",
  footer_text: "",
  extra_note: "",
};

export const RECEIPT_TOGGLES: Array<{ key: keyof ReceiptConfig; label: string }> = [
  { key: "show_logo", label: "الشعار" },
  { key: "show_store_name", label: "اسم المتجر" },
  { key: "show_store_phone", label: "هاتف المتجر" },
  { key: "show_store_address", label: "عنوان المتجر" },
  { key: "show_customer", label: "اسم العميل ورقمه" },
  { key: "show_seller", label: "اسم البائع" },
  { key: "show_barcode_column", label: "عمود الباركود (A4 فقط)" },
  { key: "show_discount", label: "سطر الخصم" },
  { key: "show_payment_methods", label: "وسائل الدفع (في الطباعة)" },
  { key: "show_exchange_policy", label: "نص سياسة الاستبدال" },
  { key: "show_qr", label: "كود QR للروابط" },
  { key: "show_location_qr", label: "كود QR لموقع المحل على الخريطة" },
];

/** Merge whatever is stored (or nothing, if the column is missing) over the defaults. */
export function parseReceiptConfig(raw: unknown): ReceiptConfig {
  const base = { ...DEFAULT_RECEIPT_CONFIG };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const merged = { ...base, ...(raw as Record<string, unknown>) };
  const parsed = receiptConfigSchema.safeParse(merged);
  return parsed.success ? parsed.data : base;
}

/** Exchange line printed on A4/screen invoices. `days` comes from store_settings.exchange_days; 0 means no line. */
export function exchangePolicyText(days: number): string {
  const n = Math.floor(Number(days));
  if (!Number.isFinite(n) || n <= 0) return "";
  const unit = n === 1 ? "يوم" : n === 2 ? "يومان" : n <= 10 ? `${n} أيام` : `${n} يومًا`;
  return `الاستبدال خلال ${unit}، مع الحفاظ على الحقوق القانونية للمستهلك.`;
}

/** English exchange line printed on thermal receipts (the shop printer has no Arabic code page). */
export function exchangePolicyTextEn(days: number): string {
  const n = Math.floor(Number(days));
  if (!Number.isFinite(n) || n <= 0) return "";
  return `Exchange within ${n} ${n === 1 ? "day" : "days"}, with statutory consumer rights preserved.`;
}
