/**
 * What to buy next, per size.
 *
 * The shop already knows what it sold and what is on the shelf. This turns the two into a
 * purchase suggestion: for every size, how many pieces sold in the window minus what is left.
 * No new table, no new setting: if the shelf covers a month of the same sales, nothing is suggested.
 */
type VariantRow = {
  quantity: number | null;
  product_variants:
    | { id: string | null; size: string | null; products: { id: string | null; name: string | null; sku: string | null } | { id: string | null; name: string | null; sku: string | null }[] | null }
    | { id: string | null; size: string | null; products: { id: string | null; name: string | null; sku: string | null } | { id: string | null; name: string | null; sku: string | null }[] | null }[]
    | null;
};

export type SizeSuggestion = { size: string; stock: number; sold: number; suggest: number };
export type ProductSuggestion = { id: string; name: string; sku: string; sizes: SizeSuggestion[]; total: number };

const one = <T,>(value: T | T[] | null | undefined): T | null =>
  Array.isArray(value) ? (value[0] ?? null) : (value ?? null);

export async function reorderSuggestions(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  days = 30,
): Promise<ProductSuggestion[]> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const { data: sales, error: salesError } = await supabase
    .from("sales")
    .select("id")
    .gte("created_at", since)
    .eq("status", "completed");
  if (salesError) throw new Error(salesError.message);

  const saleIds = (sales || []).map((sale: { id: string }) => sale.id);
  const sold = new Map<string, number>();
  if (saleIds.length) {
    const { data: items, error: itemsError } = await supabase
      .from("sale_items")
      .select("variant_id,quantity")
      .in("sale_id", saleIds);
    if (itemsError) throw new Error(itemsError.message);
    for (const item of items || []) {
      const key = String(item.variant_id);
      sold.set(key, (sold.get(key) || 0) + Number(item.quantity || 0));
    }
  }

  const { data: stockRows, error: stockError } = await supabase
    .from("inventory")
    .select("quantity,product_variants(id,size,products(id,name,sku))");
  if (stockError) throw new Error(stockError.message);

  const byProduct = new Map<string, ProductSuggestion>();
  for (const row of (stockRows || []) as VariantRow[]) {
    const variant = one(row.product_variants);
    const product = one(variant?.products);
    if (!variant?.id || !product?.id) continue;
    const stock = Number(row.quantity || 0);
    const soldCount = sold.get(variant.id) || 0;
    const suggest = Math.max(0, soldCount - stock);
    if (!suggest) continue;
    const entry =
      byProduct.get(product.id) ||
      { id: product.id, name: product.name || "—", sku: product.sku || "", sizes: [], total: 0 };
    entry.sizes.push({ size: variant.size || "—", stock, sold: soldCount, suggest });
    entry.total += suggest;
    byProduct.set(product.id, entry);
  }

  return Array.from(byProduct.values()).sort((a, b) => b.total - a.total);
}
