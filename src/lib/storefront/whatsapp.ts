// Pure helpers for the storefront's WhatsApp button: no server imports, so the product card (a
// client component) and the server pages build the same link.

/**
 * International digits for wa.me. The owner may type the number the Egyptian way (01133238551),
 * with spaces, with a plus, or already international; all of them end up as 201133238551.
 */
export function normalizeWhatsappNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = String(raw).replace(/[^\d]/g, "");
  if (!digits) return null;
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("0") && digits.length === 11) return "20" + digits.slice(1);
  return digits;
}

/**
 * Asking about one product, in one tap. The message names the product and carries its link, so the
 * shop knows what the question is about before answering. It names the product only: a size or a
 * colour is the customer's choice, not something to guess for them.
 */
export function productAskLink(
  number: string | null,
  productName: string,
  productUrl: string,
): string | null {
  const digits = normalizeWhatsappNumber(number);
  if (!digits) return null;
  const text = `عايز أسأل عن ${productName}\n${productUrl}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
