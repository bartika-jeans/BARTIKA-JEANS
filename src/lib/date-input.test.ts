/**
 * Pins the day fields: what the shop types in Arabic-Indic digits becomes the ISO day the queries
 * use, and a day that does not exist is refused instead of silently becoming the next month.
 */
import { describe, expect, it } from "vitest";
import { arabicDigits, displayDay, formatDayInput, latinDigits, parseDayInput } from "./date-input";

describe("day fields", () => {
  it("reads a typed dd/mm/yyyy, in Latin or Arabic-Indic digits", () => {
    expect(parseDayInput("05/12/2026")).toBe("2026-12-05");
    expect(parseDayInput("٥/١٢/٢٠٢٦")).toBe("2026-12-05");
    expect(parseDayInput("5-12-2026")).toBe("2026-12-05");
    expect(parseDayInput("5.12.2026")).toBe("2026-12-05");
    expect(parseDayInput("2026-12-05")).toBe("2026-12-05");
  });

  it("refuses a day that does not exist", () => {
    expect(parseDayInput("31/02/2026")).toBeUndefined();
    expect(parseDayInput("00/12/2026")).toBeUndefined();
    expect(parseDayInput("05/13/2026")).toBeUndefined();
    expect(parseDayInput("hello")).toBeUndefined();
    expect(parseDayInput("")).toBeUndefined();
    expect(parseDayInput(null)).toBeUndefined();
  });

  it("shows the day the way the field shows it", () => {
    expect(formatDayInput("2026-12-05")).toBe("05/12/2026");
    expect(formatDayInput("nonsense")).toBe("");
    expect(displayDay("2026-12-05")).toBe("٠٥/١٢/٢٠٢٦");
  });

  it("converts digits both ways", () => {
    expect(latinDigits("١٢٣٤٥٦٧٨٩٠")).toBe("1234567890");
    expect(latinDigits("۱۲۳")).toBe("123");
    expect(arabicDigits("2026")).toBe("٢٠٢٦");
  });

  it("round-trips what the field shows back to the same day", () => {
    for (const iso of ["2026-01-01", "2026-02-28", "2026-12-31"]) {
      expect(parseDayInput(formatDayInput(iso))).toBe(iso);
    }
  });
});
