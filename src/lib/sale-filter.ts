import type { SupabaseClient } from "@supabase/supabase-js";

export type SaleFilter = { category: string; type: string; style: string };

export function readSaleFilter(query: {
  category?: string;
  type?: string;
  style?: string;
}): SaleFilter {
  return {
    category: (query.category || "").trim(),
    type: (query.type || "").trim(),
    style: (query.style || "").trim(),
  };
}

export const isSaleFilterActive = (f: SaleFilter) => Boolean(f.category || f.type || f.style);

/** Distinct values that actually exist on active products, for the filter dropdowns. */
export async function saleFilterOptions(supabase: SupabaseClient) {
  const { data, error } = await supabase
    .from("products")
    .select("category,product_type,style")
    .eq("is_active", true);
  if (error) throw new Error(error.message);
  const uniq = (values: (string | null | undefined)[]) =>
    Array.from(new Set(values.filter((v): v is string => Boolean(v)))).sort((a, b) =>
      a.localeCompare(b, "ar"),
    );
  const rows = data || [];
  return {
    categories: uniq(rows.map((r) => r.category)),
    types: uniq(rows.map((r) => r.product_type)),
    styles: uniq(rows.map((r) => r.style)),
  };
}

/**
 * Resolve a category/type/style filter to the ids of the sales that contain at
 * least one matching product. Returns null when no filter is set (caller then
 * keeps every sale). Plain lookups, no nested embeds.
 */
export async function resolveFilteredSaleIds(
  supabase: SupabaseClient,
  filter: SaleFilter,
): Promise<string[] | null> {
  if (!isSaleFilterActive(filter)) return null;
  let productsQuery = supabase.from("products").select("id");
  if (filter.category) productsQuery = productsQuery.eq("category", filter.category);
  if (filter.type) productsQuery = productsQuery.eq("product_type", filter.type);
  if (filter.style) productsQuery = productsQuery.eq("style", filter.style);
  const { data: products, error: productsError } = await productsQuery;
  if (productsError) throw new Error(productsError.message);
  const productIds = (products || []).map((row) => row.id);
  if (productIds.length === 0) return [];

  const { data: variants, error: variantsError } = await supabase
    .from("product_variants")
    .select("id")
    .in("product_id", productIds);
  if (variantsError) throw new Error(variantsError.message);
  const variantIds = (variants || []).map((row) => row.id);
  if (variantIds.length === 0) return [];

  const { data: items, error: itemsError } = await supabase
    .from("sale_items")
    .select("sale_id")
    .in("variant_id", variantIds);
  if (itemsError) throw new Error(itemsError.message);
  return Array.from(new Set((items || []).map((row) => row.sale_id)));
}
