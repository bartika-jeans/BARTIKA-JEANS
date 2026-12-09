import { describe, expect, it } from "vitest";
import {
  ENROLLMENT_MESSAGES,
  decideRegistration,
  enrollmentCodeHash,
  generateEnrollmentCode,
  normalizeEnrollmentCode,
} from "./device-enrollment";

describe("device enrollment", () => {
  it("generates a code that normalizes to 12 characters", () => {
    const code = generateEnrollmentCode();
    expect(code).toMatch(/^BK-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(normalizeEnrollmentCode(code)).toHaveLength(12);
  });

  it("refuses a new install with no code", () => {
    const d = decideRegistration({ knownInstall: false, providedCode: "", activeCodeHashes: [] });
    expect(d.allowed).toBe(false);
    if (!d.allowed) {
      expect(d.status).toBe(403);
      expect(d.message).toBe(ENROLLMENT_MESSAGES.missing);
      expect(d.outcome).toBe("refused_no_code");
    }
  });

  it("refuses a wrong code", () => {
    const good = generateEnrollmentCode();
    const d = decideRegistration({
      knownInstall: false,
      providedCode: "BK-AAAA-BBBB-CCCC",
      activeCodeHashes: [enrollmentCodeHash(good)],
    });
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.message).toBe(ENROLLMENT_MESSAGES.wrong);
  });

  it("accepts the live code however it is typed", () => {
    const good = generateEnrollmentCode();
    const typed = " " + good.toLowerCase().replace(/-/g, " ") + " ";
    const d = decideRegistration({
      knownInstall: false,
      providedCode: typed,
      activeCodeHashes: [enrollmentCodeHash(good)],
    });
    expect(d).toEqual({ allowed: true, mode: "new" });
  });

  it("lets an already enrolled install rotate without a code", () => {
    expect(decideRegistration({ knownInstall: true, providedCode: "", activeCodeHashes: [] })).toEqual({
      allowed: true,
      mode: "rotate",
    });
  });

  it("stops working as soon as the code is rotated", () => {
    const oldCode = generateEnrollmentCode();
    const newCode = generateEnrollmentCode();
    // after a rotation only the new hash is live
    const d = decideRegistration({
      knownInstall: false,
      providedCode: oldCode,
      activeCodeHashes: [enrollmentCodeHash(newCode)],
    });
    expect(d.allowed).toBe(false);
  });
});
