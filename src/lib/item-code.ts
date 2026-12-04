/**
 * The code printed in the invoice's "الباركود" column is the model's own code as the shop
 * registered it (the product SKU, e.g. 02 / 13 / 14), never the long generated barcode.
 * The barcode is only a fallback for an old line whose model no longer exists.
 */
export function itemCode(input: {
  sku?: string | null;
  barcode?: string | null;
  snapshot?: string | null;
}): string {
  const sku = String(input.sku ?? "").trim();
  if (sku) return sku;
  const barcode = String(input.barcode ?? "").trim();
  if (barcode) return barcode;
  return String(input.snapshot ?? "").trim();
}
