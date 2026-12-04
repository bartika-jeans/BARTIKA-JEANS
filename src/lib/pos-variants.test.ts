import { describe, expect, it } from "vitest";
import { cartLineName, isSameProduct, switchCartVariant, variantAlternatives, variantLabel } from "./pos-variants";

const catalog = [
  { variant_id: "v32", product_id: "p1", product_name: "جينز سليم", size: "32", color: "أزرق", price: 850, stock: 4 },
  { variant_id: "v34", product_id: "p1", product_name: "جينز سليم", size: "34", color: "أزرق", price: 850, stock: 2 },
  { variant_id: "v36", product_id: "p1", product_name: "جينز سليم", size: "36", color: "أزرق", price: 850, stock: 0 },
  { variant_id: "vL", product_id: "p2", product_name: "جاكيت دنيم", size: "L", color: "أسود", price: 1250, stock: 3 },
];

const cart = [
  { variant_id: "v32", name: "جينز سليم · 32 / أزرق", price: 850, qty: 3, stock: 4, product_id: "p1", size: "32", color: "أزرق" },
];

describe("variantLabel / cartLineName", () => {
  it("joins size and colour", () => {
    expect(variantLabel({ size: "32", color: "أزرق" })).toBe("32 / أزرق");
    expect(variantLabel({ size: null, color: null })).toBe("مقاس موحد");
    expect(cartLineName("جينز سليم", "32", "أزرق")).toBe("جينز سليم · 32 / أزرق");
  });
});

describe("isSameProduct", () => {
  it("prefers product ids", () => {
    expect(isSameProduct({ product_id: "p1" }, { product_id: "p1" })).toBe(true);
    expect(isSameProduct({ product_id: "p1" }, { product_id: "p2" })).toBe(false);
  });

  it("falls back to the name for old offline caches without ids", () => {
    expect(isSameProduct({ product_name: "جينز سليم" }, { name: "جينز سليم · 32 / أزرق" })).toBe(true);
    expect(isSameProduct({ product_name: "جينز سليم" }, { product_name: "جاكيت دنيم" })).toBe(false);
    expect(isSameProduct({ product_name: "جينز سليم" }, { product_name: "جينز سليم" })).toBe(true);
  });
});

describe("variantAlternatives", () => {
  it("lists other in-stock variants of the same product only", () => {
    expect(variantAlternatives(catalog, cart[0]).map((v) => v.variant_id)).toEqual(["v34"]);
  });
});

describe("switchCartVariant", () => {
  it("moves the line and keeps the quantity", () => {
    const result = switchCartVariant(cart, "v32", catalog[1]);
    expect(result.ok).toBe(true);
    expect(result.cart).toHaveLength(1);
    expect(result.cart[0].variant_id).toBe("v34");
    expect(result.cart[0].qty).toBe(2); // clamped to the target stock
    expect(result.cart[0].size).toBe("34");
  });

  it("refuses an out-of-stock target", () => {
    const result = switchCartVariant(cart, "v32", catalog[2]);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("out_of_stock");
    expect(result.cart).toBe(cart);
  });

  it("refuses an unknown line", () => {
    expect(switchCartVariant(cart, "nope", catalog[1]).reason).toBe("not_found");
  });

  it("merges into a line that already holds the target variant", () => {
    const two = [...cart, { variant_id: "v34", name: "جينز سليم · 34 / أزرق", price: 850, qty: 1, stock: 2, product_id: "p1", size: "34", color: "أزرق" }];
    const result = switchCartVariant(two, "v32", catalog[1]);
    expect(result.merged).toBe(true);
    expect(result.cart).toHaveLength(1);
    expect(result.cart[0].qty).toBe(2);
  });

  it("does nothing when the target is the same variant", () => {
    const result = switchCartVariant(cart, "v32", catalog[0]);
    expect(result.ok).toBe(true);
    expect(result.cart).toEqual(cart);
  });
});
