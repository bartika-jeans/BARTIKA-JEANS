import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { cairoToday, isValidDay } from "@/lib/day-range";
import type { DbClient } from "@/lib/daily-export";
import { XLSX_MIME, dayWorkbook, runningWorkbook } from "@/lib/report-files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Admin-only download of the day workbook (kind=day) or the running all-time workbook (kind=running).
export async function GET(request: Request) {
  const { supabase } = await requireAdmin();
  const db = supabase as unknown as DbClient;
  const url = new URL(request.url);
  const today = cairoToday();
  const day = url.searchParams.get("day") || today;
  if (!isValidDay(day)) return NextResponse.json({ error: "تاريخ غير صالح" }, { status: 400 });
  const kind = url.searchParams.get("kind") === "running" ? "running" : "day";
  try {
    const bytes = kind === "running" ? (await runningWorkbook(db, today)).bytes : await dayWorkbook(db, day);
    const name = kind === "running" ? "bartika-running.xlsx" : `bartika-daily-${day}.xlsx`;
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": XLSX_MIME,
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "تعذر التوليد" }, { status: 500 });
  }
}
