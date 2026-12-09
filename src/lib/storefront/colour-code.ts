/** The model code of a colour, e.g. 01 for VINTAGE BLUE. Colour names compare case-insensitively. */
export function codeFor(codes: Record<string, string> | null | undefined, color: string | null | undefined): string | null {
  if (!codes || !color) return null;
  const code = codes[color.trim().toLocaleLowerCase("ar")];
  return code ? code.trim() || null : null;
}

/** Barcode of a variant: the colour's model code, then the size, as `01-30`. */
export function variantBarcode(code: string | null | undefined, size: string | null | undefined): string | null {
  const clean = String(code || "").trim();
  const sizeText = String(size || "").trim();
  if (!clean || !sizeText) return null;
  return `${clean}-${sizeText}`;
}
