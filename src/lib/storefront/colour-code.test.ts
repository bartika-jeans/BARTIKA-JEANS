import { describe, expect, it } from "vitest";
import { codeFor, variantBarcode } from "./colour-code";

describe("colour codes", () => {
  const codes = { "vintage blue": "01", "light blue": "02", "black washed": "03" };

  it("finds the code of a colour regardless of case or padding", () => {
    expect(codeFor(codes, "VINTAGE BLUE")).toBe("01");
    expect(codeFor(codes, " Black Washed ")).toBe("03");
  });

  it("returns null when the colour has no code", () => {
    expect(codeFor(codes, "GREY")).toBeNull();
    expect(codeFor(codes, "")).toBeNull();
    expect(codeFor(null, "VINTAGE BLUE")).toBeNull();
  });

  it("builds the barcode from the colour code and the size", () => {
    expect(variantBarcode("03", "38")).toBe("03-38");
    expect(variantBarcode("", "38")).toBeNull();
    expect(variantBarcode("01", "")).toBeNull();
  });
});
