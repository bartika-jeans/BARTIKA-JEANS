/**
 * Pins the one money format the shop reads everywhere: Arabic-Indic digits, Arabic decimal and
 * thousands separators, two decimals, and the currency only where it belongs. The screen, the
 * receipt and the statement must agree, and a Latin digit in money is the kind of thing the shop
 * owner notices on paper immediately.
 */
import { describe, expect, it } from "vitest";
import { money, moneyNum } from "./money";

describe("money", () => {
  it("writes amounts in Arabic-Indic digits with Arabic separators", () => {
    expect(moneyNum(1234.5)).toBe("١٬٢٣٤٫٥٠");
    expect(moneyNum(1234567.891)).toBe("١٬٢٣٤٬٥٦٧٫٨٩");
  });

  it("keeps the minus sign for what is owed", () => {
    expect(moneyNum(-12)).toBe("-١٢٫٠٠");
    expect(money(-12.5)).toBe("-١٢٫٥٠ ج.م");
  });

  it("treats a missing or unreadable amount as zero instead of printing NaN", () => {
    expect(moneyNum(null)).toBe("٠٫٠٠");
    expect(moneyNum(undefined)).toBe("٠٫٠٠");
    expect(moneyNum("")).toBe("٠٫٠٠");
    expect(moneyNum("not a number")).toBe("٠٫٠٠");
    expect(money(NaN)).toBe("٠٫٠٠ ج.م");
  });

  it("accepts numbers that arrive as text from a form", () => {
    expect(moneyNum("1500")).toBe("١٬٥٠٠٫٠٠");
    expect(money("0")).toBe("٠٫٠٠ ج.م");
  });

  it("never leaves a Latin digit in an amount", () => {
    for (const value of [0, 7.5, 999, 1234.56, -3]) {
      expect(money(value)).not.toMatch(/[0-9]/);
      expect(moneyNum(value)).not.toMatch(/[0-9]/);
    }
  });
});
