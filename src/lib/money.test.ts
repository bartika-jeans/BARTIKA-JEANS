import { describe, expect, it } from "vitest";
import { money, moneyNum } from "./money";

describe("money", () => {
  it("writes Latin digits with the EGP label", () => {
    expect(money(550)).toBe("\u2066550.00 EGP\u2069");
    expect(money("1250.5")).toBe("\u20661,250.50 EGP\u2069");
  });

  it("keeps thousands separators and two decimals", () => {
    expect(moneyNum(12345.678)).toBe("12,345.68");
    expect(moneyNum(0)).toBe("0.00");
  });

  it("marks negatives and never returns Arabic-Indic digits", () => {
    expect(money(-40)).toBe("\u2066-40.00 EGP\u2069");
    expect(money(550)).not.toMatch(/[\u0660-\u0669]/);
  });

  it("treats missing values as zero", () => {
    expect(money(null)).toBe("\u20660.00 EGP\u2069");
    expect(money(undefined)).toBe("\u20660.00 EGP\u2069");
  });
});
