import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { cairoToday } from "@/lib/day-range";
import type { DbClient } from "@/lib/daily-export";
import { cloudinaryEnv } from "@/lib/cloudinary-backup";
import { uploadDailyReports } from "@/lib/cloudinary-private";
import { XLSX_MIME, dayWorkbook, runningWorkbook } from "@/lib/report-files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request: Request, secret: string) {
  const given = Buffer.from(request.headers.get("authorization") || "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

// Runs just after midnight Cairo: reports the day that just ended. Same guards as the nightly backup.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const env = cloudinaryEnv();
  if (!secret || !serviceKey || !url || !env) {
    return NextResponse.json({ error: "التقرير اليومي غير مفعّل: متغيرات البيئة ناقصة" }, { status: 503 });
  }
  if (!authorized(request, secret)) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  try {
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const db = admin as unknown as DbClient;
    const day = cairoToday(new Date(Date.now() - 6 * 3600 * 1000)); // 00:00-01:00 Cairo, so 6h back is yesterday
    const running = await runningWorkbook(db, cairoToday());
    const result = await uploadDailyReports(env, [
      { name: `bartika-daily-${day}.xlsx`, bytes: await dayWorkbook(db, day), mime: XLSX_MIME },
      { name: "bartika-running.xlsx", bytes: running.bytes, mime: XLSX_MIME },
    ]);
    return NextResponse.json({ ok: result.failed.length === 0, day, ...result, runningSince: running.since }, { status: result.failed.length ? 500 : 200 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "تعذر التوليد" }, { status: 500 });
  }
}
