import { describe, expect, it } from "vitest";
import { reorderSuggestions } from "./reorder";

/** Minimal chainable stub: each from(table) returns the rows registered for that table. */
function stub(tables: Record<string, unknown[]>) {
  const chain = (rows: unknown[]) => {
    const api: Record<string, unknown> = {};
    for (const method of ["select", "gte", "eq", "in", "order", "limit"]) {
      api[method] = () => api;
    }
    (api as { then: unknown }).then = (resolve: (value: { data: unknown[]; error: null }) => void) =>
      resolve({ data: rows, error: null });
    return api;
  };
  return { from: (table: string) => chain(tables[table] || []) };
}

describe("reorder suggestions", () => {
  it("suggests sold minus stock, per size, and skips sizes that are covered", async () => {
    const db = stub({
      sales: [{ id: "s1" }],
      sale_items: [
        { variant_id: "v32", quantity: 6 },
        { variant_id: "v34", quantity: 1 },
      ],
      inventory: [
        { quantity: 2, product_variants: { id: "v32", size: "32", products: { id: "p1", name: "ريلاكسد", sku: "R1" } } },
        { quantity: 5, product_variants: { id: "v34", size: "34", products: { id: "p1", name: "ريلاكسد", sku: "R1" } } },
        { quantity: 0, product_variants: { id: "v36", size: "36", products: { id: "p1", name: "ريلاكسد", sku: "R1" } } },
      ],
    });
    const result = await reorderSuggestions(db);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("ريلاكسد");
    expect(result[0].total).toBe(4);
    expect(result[0].sizes).toEqual([{ size: "32", stock: 2, sold: 6, suggest: 4 }]);
  });

  it("says nothing when the shelf covers a month of sales", async () => {
    const db = stub({
      sales: [{ id: "s1" }],
      sale_items: [{ variant_id: "v32", quantity: 2 }],
      inventory: [
        { quantity: 9, product_variants: { id: "v32", size: "32", products: { id: "p1", name: "ريلاكسد", sku: "R1" } } },
      ],
    });
    expect(await reorderSuggestions(db)).toEqual([]);
  });

  it("sorts by the biggest shortage first", async () => {
    const db = stub({
      sales: [{ id: "s1" }],
      sale_items: [
        { variant_id: "a", quantity: 10 },
        { variant_id: "b", quantity: 4 },
      ],
      inventory: [
        { quantity: 0, product_variants: { id: "a", size: "32", products: { id: "p1", name: "أ", sku: "A" } } },
        { quantity: 0, product_variants: { id: "b", size: "32", products: { id: "p2", name: "ب", sku: "B" } } },
      ],
    });
    const result = await reorderSuggestions(db);
    expect(result.map((item) => item.name)).toEqual(["أ", "ب"]);
  });
});
