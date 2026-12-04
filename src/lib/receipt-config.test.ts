import { describe, expect, it } from "vitest";
import { DEFAULT_RECEIPT_CONFIG, parseReceiptConfig } from "./receipt-config";

describe("parseReceiptConfig", () => {
  it("falls back to defaults for missing or invalid data", () => {
    expect(parseReceiptConfig(undefined)).toEqual(DEFAULT_RECEIPT_CONFIG);
    expect(parseReceiptConfig(null)).toEqual(DEFAULT_RECEIPT_CONFIG);
    expect(parseReceiptConfig([])).toEqual(DEFAULT_RECEIPT_CONFIG);
    expect(parseReceiptConfig({ show_logo: "yes" })).toEqual(DEFAULT_RECEIPT_CONFIG);
  });
  it("merges partial stored config over defaults", () => {
    const c = parseReceiptConfig({ show_seller: true, footer_text: "شكرا" });
    expect(c.show_seller).toBe(true);
    expect(c.footer_text).toBe("شكرا");
    expect(c.show_logo).toBe(true);
  });
  it("fixes paper width at 80mm and normalises any stored value", () => {
    expect(parseReceiptConfig(undefined).paper_width).toBe("80");
    expect(parseReceiptConfig({ paper_width: "58" }).paper_width).toBe("80");
    expect(parseReceiptConfig({ paper_width: "76" }).paper_width).toBe("80");
    expect(parseReceiptConfig({ paper_width: 80 }).paper_width).toBe("80");
  });
  it("defaults location QR to the store map link and rejects non-https", () => {
    expect(parseReceiptConfig({}).location_url).toContain("31.190217,29.910477");
    expect(parseReceiptConfig({ location_url: "http://x.com" })).toEqual(DEFAULT_RECEIPT_CONFIG);
  });
});
