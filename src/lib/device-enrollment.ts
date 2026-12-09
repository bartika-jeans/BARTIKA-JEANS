import { createHash, randomBytes } from "node:crypto";

// The code the shop hands a new till once. It is shown once when generated and stored only as a
// hash, so a database read cannot recover a live code. Devices already enrolled never need it.

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

export function generateEnrollmentCode(): string {
  const bytes = randomBytes(12);
  let out = "";
  for (let i = 0; i < 12; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return `BK-${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}

export function normalizeEnrollmentCode(raw: string): string {
  const compact = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  // The BK- prefix is decoration: the owner may type the code with or without it.
  return compact.startsWith("BK") && compact.length > 2 ? compact.slice(2) : compact;
}

export function enrollmentCodeHash(raw: string): string {
  return createHash("sha256").update(normalizeEnrollmentCode(raw)).digest("hex");
}

export const ENROLLMENT_MESSAGES = {
  missing: "كود تسجيل الجهاز مطلوب. اطلبه من صاحب المحل واكتبه في شاشة تسجيل الجهاز.",
  wrong: "كود تسجيل الجهاز غير صحيح أو منتهي. اطلب كود جديد من صاحب المحل.",
} as const;

export type RegistrationDecision =
  | { allowed: true; mode: "rotate" | "new" }
  | { allowed: false; status: number; message: string; outcome: string };

/**
 * Whether this registration may go ahead.
 * - an install the shop already enrolled rotates its token with no code (a reinstall or a lost
 *   token file must not need the owner again, and an install id is a random uuid nobody can guess)
 * - a new install needs a code that matches a live hash
 */
export function decideRegistration(input: {
  knownInstall: boolean;
  providedCode: string;
  activeCodeHashes: string[];
}): RegistrationDecision {
  if (input.knownInstall) return { allowed: true, mode: "rotate" };
  const code = normalizeEnrollmentCode(input.providedCode);
  if (!code) {
    return { allowed: false, status: 403, message: ENROLLMENT_MESSAGES.missing, outcome: "refused_no_code" };
  }
  if (!input.activeCodeHashes.includes(enrollmentCodeHash(code))) {
    return { allowed: false, status: 403, message: ENROLLMENT_MESSAGES.wrong, outcome: "refused_bad_code" };
  }
  return { allowed: true, mode: "new" };
}
