import { createClient } from "@/lib/supabase/server";

import type { PublicAvailability } from "@/lib/storefront/availability";

/** What a customer is allowed to know about a size: two states, no quantities, ever. */
export type Availability = PublicAvailability;

export type CatalogVariant = {
  id: string;
  size: string | null;
  color: string | null;
  availability: Availability;
};

export type CatalogProduct = {
  id: string;
  sku: string;
  name: string;
  nameEn: string | null;
  category: string;
  price: number;
  image: string | null;
  variants: CatalogVariant[];
};

type Row = {
  product_id: string;
  product_sku: string;
  product_name: string;
  product_name_en: string | null;
  category: string;
  sale_price: number;
  image_url: string | null;
  variant_id: string;
  size: string | null;
  color: string | null;
  availability: Availability;
};

function group(rows: Row[]): CatalogProduct[] {
  const products = new Map<string, CatalogProduct>();
  for (const row of rows) {
    const current = products.get(row.product_id) || {
      id: row.product_id,
      sku: row.product_sku,
      name: row.product_name,
      nameEn: row.product_name_en,
      category: row.category,
      price: Number(row.sale_price),
      image: row.image_url,
      variants: [],
    };
    current.variants.push({
      id: row.variant_id,
      size: row.size,
      color: row.color,
      availability: row.availability,
    });
    products.set(row.product_id, current);
  }
  return Array.from(products.values());
}

/** Everything on sale, one entry per model, each with the variants that actually have stock. */
export async function loadCatalog(): Promise<CatalogProduct[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_public_catalog");
  if (error) throw new Error("تعذر تحميل المنتجات المتاحة: " + error.message);
  return group((data || []) as unknown as Row[]);
}

/** Extra photos for the product page, in the order the admin put them. */
export async function loadProductImages(productId: string): Promise<string[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("product_images")
    .select("url")
    .eq("product_id", productId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) return [];
  return (data || []).map((row) => row.url).filter(Boolean);
}

export async function loadProduct(sku: string): Promise<CatalogProduct | null> {
  const catalog = await loadCatalog();
  return catalog.find((product) => product.sku === sku) ?? null;
}

export function colorsOf(product: CatalogProduct): string[] {
  return Array.from(new Set(product.variants.map((v) => v.color).filter((c): c is string => Boolean(c))));
}

export function sizesOf(product: CatalogProduct): string[] {
  const sizes = product.variants.map((v) => v.size).filter((s): s is string => Boolean(s));
  return Array.from(new Set(sizes)).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
}
