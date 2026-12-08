import { describe, expect, it } from "vitest";
import { orderableVariants, sizesOf } from "./variants";
import type { CatalogProduct } from "./catalog";

function product(variants: { size: string; availability: "available" | "out" }[]): CatalogProduct {
  return {
    id: "p1",
    sku: "1",
    name: "موديل",
    nameEn: null,
    category: "جينز",
    price: 600,
    image: null,
    variants: variants.map((v, index) => ({ id: `v${index}`, size: v.size, color: null, availability: v.availability })),
  };
}

describe("what the shop shows", () => {
  it("hides a size the owner marked غير متوفر", () => {
    const p = product([
      { size: "30", availability: "available" },
      { size: "32", availability: "out" },
      { size: "34", availability: "available" },
    ]);
    expect(sizesOf(p)).toEqual(["30", "34"]);
    expect(orderableVariants(p)).toHaveLength(2);
  });

  it("keeps the product orderable when every size is marked out", () => {
    const p = product([{ size: "32", availability: "out" }]);
    expect(orderableVariants(p)).toHaveLength(1);
    expect(sizesOf(p)).toEqual(["32"]);
  });
});
