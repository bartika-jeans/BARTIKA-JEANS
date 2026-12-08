import { describe, expect, it } from "vitest";
import { BRAND_RECEIPT_ADDRESS, storeAddress } from "./brand";

describe("the address on customer paper", () => {
  it("prints what Settings holds", () => {
    expect(storeAddress("١٥ شارع تاني")).toBe("١٥ شارع تاني");
    expect(storeAddress("  محرم بك  ")).toBe("محرم بك");
  });

  // An empty settings field used to print a blank line where the shop address belongs.
  it("never prints a blank line when Settings is empty", () => {
    expect(storeAddress("")).toBe(BRAND_RECEIPT_ADDRESS);
    expect(storeAddress("   ")).toBe(BRAND_RECEIPT_ADDRESS);
    expect(storeAddress(null)).toBe(BRAND_RECEIPT_ADDRESS);
    expect(storeAddress(undefined)).toBe(BRAND_RECEIPT_ADDRESS);
  });
});
