// Same-origin copy of the official logo (emerald velvet + gold monogram). Works offline and needs no Cloudinary upload.
export const BRAND_LOGO_URL = "/bartika-logo.webp";

// Exact storefront address printed on BARTIKA receipts (Arabic: A4/screen, English: thermal receipts).
export const BRAND_RECEIPT_ADDRESS = "محرم بك، شارع الحديني";
export const BRAND_RECEIPT_ADDRESS_EN = "Moharram Bek, El-Hadiny St.";

/**
 * The one address that goes on customer paper. Settings owns it; the brand address is only the
 * stand-in for a shop that has not filled the field in yet, so paper is never printed blank.
 */
export function storeAddress(address?: string | null): string {
  const typed = (address || "").trim();
  return typed || BRAND_RECEIPT_ADDRESS;
}
export const BRAND_TRADEMARK = "BARTIKA JEANS™";

export const BRAND_COLORS = {
  forestBlack: "#03140b",
  forest: "#073824",
  emerald: "#12744c",
  emeraldHighlight: "#1f8f5f",
  gold: "#e1ba56",
  goldLight: "#f9d889",
  goldDeep: "#8a6a14",
} as const;
