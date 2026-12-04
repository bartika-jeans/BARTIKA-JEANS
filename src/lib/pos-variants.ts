/**
 * POS cart variant switching: pick a different size/colour for a line already in the cart
 * without losing the quantity, and merge when the target is already there.
 * Pure functions so the offline POS and the online cart can share the behaviour.
 */

export type PosVariant = {
  variant_id: string;
  product_id?: string | null;
  product_name: string;
  size: string | null;
  color: string | null;
  price: number;
  stock: number;
};

export type PosCartLine = {
  variant_id: string;
  name: string;
  price: number;
  qty: number;
  stock: number;
  product_id?: string | null;
  size?: string | null;
  color?: string | null;
};

export function variantLabel(variant: { size?: string | null; color?: string | null }): string {
  const parts = [variant.size, variant.color].filter((part) => part && String(part).trim());
  return parts.length ? parts.join(" / ") : "مقاس موحد";
}

export function cartLineName(productName: string, size: string | null, color: string | null): string {
  return productName + " · " + variantLabel({ size, color });
}

/** Two catalog rows are the same product when the ids match; older caches have no id, so fall back to the name. */
export function isSameProduct(
  a: { product_id?: string | null; product_name?: string | null; name?: string | null },
  b: { product_id?: string | null; product_name?: string | null; name?: string | null },
): boolean {
  if (a.product_id && b.product_id) return a.product_id === b.product_id;
  // Cart lines carry "product · size / colour", so a prefix match is the product name itself.
  const left = a.product_name ?? a.name ?? "";
  const right = b.product_name ?? b.name ?? "";
  return left !== "" && right !== "" && (left === right || left.startsWith(right) || right.startsWith(left));
}

/** Every other size/colour of the same product that is in stock, cheapest label order kept stable. */
export function variantAlternatives<T extends PosVariant>(catalog: T[], line: PosCartLine): T[] {
  return catalog.filter(
    (item) => item.variant_id !== line.variant_id && isSameProduct(item, line) && item.stock > 0,
  );
}

export type SwitchResult = {
  cart: PosCartLine[];
  ok: boolean;
  reason?: "not_found" | "out_of_stock";
  merged?: boolean;
};

/**
 * Move a cart line to another variant of the same product.
 * Quantity is kept but clamped to the target's stock; if the target is already in the
 * cart the two lines merge (clamped), because one line per variant keeps stock exact.
 */
export function switchCartVariant(
  cart: PosCartLine[],
  fromVariantId: string,
  target: PosVariant,
): SwitchResult {
  const line = cart.find((item) => item.variant_id === fromVariantId);
  if (!line) return { cart, ok: false, reason: "not_found" };
  if (target.variant_id === fromVariantId) return { cart, ok: true };
  if (!(target.stock > 0)) return { cart, ok: false, reason: "out_of_stock" };

  const moved: PosCartLine = {
    variant_id: target.variant_id,
    name: cartLineName(target.product_name, target.size, target.color),
    price: target.price,
    qty: Math.min(line.qty, target.stock),
    stock: target.stock,
    product_id: target.product_id ?? line.product_id ?? null,
    size: target.size,
    color: target.color,
  };

  const existing = cart.find((item) => item.variant_id === target.variant_id);
  if (existing) {
    const mergedQty = Math.min(existing.stock, existing.qty + moved.qty);
    return {
      cart: cart
        .filter((item) => item.variant_id !== fromVariantId)
        .map((item) => (item.variant_id === target.variant_id ? { ...item, qty: mergedQty } : item)),
      ok: true,
      merged: true,
    };
  }

  return {
    cart: cart.map((item) => (item.variant_id === fromVariantId ? moved : item)),
    ok: true,
  };
}
