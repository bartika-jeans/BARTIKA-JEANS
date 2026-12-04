import { buildXlsx } from "@/lib/xlsx-writer";
import { buildDayReport, buildRunningReport, type DbClient } from "@/lib/daily-export";
import { MAX_PRIVATE_BYTES } from "@/lib/cloudinary-private";

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function dayWorkbook(db: DbClient, day: string, canExpenses = true) {
  const report = await buildDayReport(db, day, canExpenses);
  return buildXlsx(report.sheets);
}

/** All-time workbook; if it would exceed the free raw limit, keep only the current year. */
export async function runningWorkbook(db: DbClient, today: string, canExpenses = true): Promise<{ bytes: Buffer; since: string | null }> {
  const all = buildXlsx((await buildRunningReport(db, undefined, canExpenses)).sheets);
  if (all.length <= MAX_PRIVATE_BYTES) return { bytes: all, since: null };
  const since = `${today.slice(0, 4)}-01-01T00:00:00+02:00`;
  return { bytes: buildXlsx((await buildRunningReport(db, since, canExpenses)).sheets), since };
}
