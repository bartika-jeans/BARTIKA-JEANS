import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { cairoToday, isValidDay } from "@/lib/day-range";
import type { DbClient } from "@/lib/daily-export";
import { cloudinaryEnv } from "@/lib/cloudinary-backup";
import { uploadDailyReports } from "@/lib/cloudinary-private";
import { XLSX_MIME, dayWorkbook, runningWorkbook } from "@/lib/report-files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// "Generate now" from the app: private copy of the day + running workbooks on Cloudinary.
export async function POST(request: Request) {
  const { supabase } = await requireAdmin();
  const db = supabase as unknown as DbClient;
  const env = cloudinaryEnv();
  if (!env) return NextResponse.json({ error: "إعدادات Cloudinary غير مكتملة" }, { status: 503 });
  const today = cairoToday();
  const day = new URL(request.url).searchParams.get("day") || today;
  if (!isValidDay(day)) return NextResponse.json({ error: "تاريخ غير صالح" }, { status: 400 });
  try {
    const running = await runningWorkbook(db, today);
    const result = await uploadDailyReports(env, [
      { name: `bartika-daily-${day}.xlsx`, bytes: await dayWorkbook(db, day), mime: XLSX_MIME },
      { name: "bartika-running.xlsx", bytes: running.bytes, mime: XLSX_MIME },
    ]);
    return NextResponse.json({ ok: result.failed.length === 0, ...result, runningSince: running.since });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "تعذر الرفع" }, { status: 500 });
  }
}
