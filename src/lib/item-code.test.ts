import { describe, expect, it } from "vitest";
import { itemCode } from "./item-code";

describe("itemCode", () => {
  it("prefers the model's own code (SKU) over the long generated barcode", () => {
    expect(itemCode({ sku: "02", barcode: "17963218205260001" })).toBe("02");
  });

  it("falls back to the barcode when the model has no code", () => {
    expect(itemCode({ sku: null, barcode: "17963218205260001" })).toBe("17963218205260001");
  });

  it("falls back to the line snapshot when neither is available", () => {
    expect(itemCode({ sku: "  ", barcode: "", snapshot: "BJK-0001" })).toBe("BJK-0001");
  });

  it("returns an empty string instead of undefined text", () => {
    expect(itemCode({})).toBe("");
  });
});
