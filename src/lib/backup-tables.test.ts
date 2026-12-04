import { describe, expect, it } from "vitest";
import { EXPORT_TABLES } from "./backup";

describe("backup table list", () => {
  it("covers the tables a restore cannot live without", () => {
    for (const t of ["profiles", "manager_permissions", "product_images", "sales", "products", "inventory"]) {
      expect(EXPORT_TABLES as readonly string[]).toContain(t);
    }
  });
  it("has no duplicates", () => {
    expect(new Set(EXPORT_TABLES).size).toBe(EXPORT_TABLES.length);
  });
});
