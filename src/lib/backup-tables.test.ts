import { describe, expect, it } from "vitest";
import { EXPORT_TABLES } from "./backup";

describe("backup table list", () => {
  it("covers the tables a restore cannot live without", () => {
    for (const t of ["profiles", "manager_permissions", "product_images", "sales", "products", "inventory"]) {
      expect(EXPORT_TABLES as readonly string[]).toContain(t);
    }
  });
  // The gap register found the money tables missing: a restore from a backup without these comes
  // back with every customer's credit balance and every loyalty point gone.
  it("covers the customer money and device tables", () => {
    for (const t of [
      "customer_store_credit",
      "store_credit_entries",
      "customer_loyalty",
      "loyalty_entries",
      "device_registrations",
      "store_videos",
      "layaway_orders",
      "layaway_items",
      "layaway_payments",
    ]) {
      expect(EXPORT_TABLES as readonly string[]).toContain(t);
    }
  });
  it("has no duplicates", () => {
    expect(new Set(EXPORT_TABLES).size).toBe(EXPORT_TABLES.length);
  });
});
