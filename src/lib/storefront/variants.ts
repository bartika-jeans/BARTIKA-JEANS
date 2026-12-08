/**
 * What the customer is allowed to see and choose.
 *
 * The owner marks a size غير متوفر in the admin; that size disappears from the shop entirely.
 * When every size is marked out the product keeps its old behaviour (orderable, the shop confirms
 * by phone), because a product page with no way to order is a dead end for a customer.
 */
type Variant = { size: string | null; color: string | null; availability: "available" | "out" };

export function orderableVariants<T extends Variant>(product: { variants: T[] }): T[] {
  const open = product.variants.filter((variant) => variant.availability !== "out");
  return open.length ? open : product.variants;
}

export function colorsOf(product: { variants: Variant[] }): string[] {
  return Array.from(new Set(orderableVariants(product).map((v) => v.color).filter((c): c is string => Boolean(c))));
}

export function sizesOf(product: { variants: Variant[] }): string[] {
  const sizes = orderableVariants(product).map((v) => v.size).filter((s): s is string => Boolean(s));
  return Array.from(new Set(sizes)).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
}
