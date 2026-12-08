/**
 * The shop runs on Cairo time. A server-rendered date without an explicit zone is
 * formatted in UTC, which is two hours behind the wall clock on the shop floor and
 * does not match the printed receipt.
 */
const TZ = "Africa/Cairo";

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Day, month, year in Cairo. */
export function cairoDate(value: string | number | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) return "—";
  return d.toLocaleDateString("ar-EG", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** Day, month, year, hour and minute in Cairo. */
export function cairoDateTime(value: string | number | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) return "—";
  return d.toLocaleString("ar-EG", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Hour and minute in Cairo. */
export function cairoTime(value: string | number | Date | null | undefined): string {
  const d = toDate(value);
  if (!d) return "—";
  return d.toLocaleTimeString("ar-EG", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
}
