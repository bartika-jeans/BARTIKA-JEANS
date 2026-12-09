import { describe, expect, it } from "vitest";
import { money, moneyNum } from "./money";

describe("money", () => {
  it("writes Latin digits with the EGP label", () => {
    expect(money(550)).toBe("550.00 EGP");
    expect(money("1250.5")).toBe("1,250.50 EGP");
  });

  it("keeps thousands separators and two decimals", () => {
    expect(moneyNum(12345.678)).toBe("12,345.68");
    expect(moneyNum(0)).toBe("0.00");
  });

  it("marks negatives and never returns Arabic-Indic digits", () => {
    expect(money(-40)).toBe("-40.00 EGP");
    expect(money(550)).not.toMatch(/[\u0660-\u0669]/);
  });

  it("treats missing values as zero", () => {
    expect(money(null)).toBe("0.00 EGP");
    expect(money(undefined)).toBe("0.00 EGP");
  });
});
