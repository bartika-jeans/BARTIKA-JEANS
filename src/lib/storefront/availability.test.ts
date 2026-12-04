import { describe, expect, it } from "vitest";
import {
  AVAILABILITY_AVAILABLE_AR,
  AVAILABILITY_OUT_AR,
  availabilityLabel,
  isOrderable,
  normalizeAvailability,
} from "./availability";

describe("customer availability", () => {
  it("shows متوفر for available, storage and unknown values", () => {
    expect(availabilityLabel("available")).toBe(AVAILABILITY_AVAILABLE_AR);
    expect(availabilityLabel("storage")).toBe(AVAILABILITY_AVAILABLE_AR);
    expect(availabilityLabel(null)).toBe(AVAILABILITY_AVAILABLE_AR);
    expect(availabilityLabel(undefined)).toBe(AVAILABILITY_AVAILABLE_AR);
    expect(availabilityLabel("")).toBe(AVAILABILITY_AVAILABLE_AR);
  });

  it("shows غير متوفر only when the admin marked the size out", () => {
    expect(availabilityLabel("out")).toBe(AVAILABILITY_OUT_AR);
  });

  it("never returns a number or a quantity word", () => {
    for (const value of ["available", "storage", "out", null, 0, 3]) {
      const label = availabilityLabel(value);
      expect(label === AVAILABILITY_AVAILABLE_AR || label === AVAILABILITY_OUT_AR).toBe(true);
      expect(/\d/.test(label)).toBe(false);
    }
  });

  it("keeps only the two public states", () => {
    expect(normalizeAvailability("storage")).toBe("available");
    expect(normalizeAvailability("out")).toBe("out");
  });

  it("marks only the out state as not orderable", () => {
    expect(isOrderable("available")).toBe(true);
    expect(isOrderable("storage")).toBe(true);
    expect(isOrderable("out")).toBe(false);
  });
});
