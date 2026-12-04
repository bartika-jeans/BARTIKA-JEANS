/** The only two states a customer ever sees. The admin sets them; stock never decides them. */
export type PublicAvailability = "available" | "out";

export const AVAILABILITY_AVAILABLE_AR = "متوفر";
export const AVAILABILITY_OUT_AR = "غير متوفر";

/** Anything that is not explicitly marked نفذ by the admin shows as متوفر. */
export function normalizeAvailability(value: unknown): PublicAvailability {
  return value === "out" ? "out" : "available";
}

export function availabilityLabel(value: unknown): string {
  return normalizeAvailability(value) === "out" ? AVAILABILITY_OUT_AR : AVAILABILITY_AVAILABLE_AR;
}

export function isOrderable(value: unknown): boolean {
  return normalizeAvailability(value) !== "out";
}
