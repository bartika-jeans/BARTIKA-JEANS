/**
 * Date fields are typed by hand: the shop owner reads and writes day/month/year.
 * A browser date picker shows mm/dd/yyyy and cannot be told otherwise, so the
 * fields are plain text and the query string keeps the ISO day it always had.
 */
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DMY = /^(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{4})$/;

/** Whatever he typed, to the ISO day the queries use. Undefined when it is not a real date. */
export function parseDayInput(value?: string | null): string | undefined {
  const s = String(value ?? "").trim();
  if (!s) return undefined;
  if (ISO.test(s)) return Number.isNaN(Date.parse(s)) ? undefined : s;
  const m = s.match(DMY);
  if (!m) return undefined;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const probe = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(probe.getTime())) return undefined;
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return undefined;
  }
  return iso;
}

/** ISO day to the dd/mm/yyyy the field shows. */
export function formatDayInput(iso?: string | null): string {
  const s = String(iso ?? "").trim();
  if (!ISO.test(s)) return "";
  const [y, m, d] = s.split("-");
  return `${d}/${m}/${y}`;
}
