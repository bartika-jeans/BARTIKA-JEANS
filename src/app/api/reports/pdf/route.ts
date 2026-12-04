import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { isValidDay } from "@/lib/day-range";
import { cloudinaryEnv } from "@/lib/cloudinary-backup";
import { uploadPrivateFile } from "@/lib/cloudinary-private";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// The desktop app renders the day's PDF locally and posts it here so a private copy also lives on Cloudinary.
export async function POST(request: Request) {
  await requireAdmin();
  const env = cloudinaryEnv();
  if (!env) return NextResponse.json({ error: "إعدادات Cloudinary غير مكتملة" }, { status: 503 });
  const day = new URL(request.url).searchParams.get("day") || "";
  if (!isValidDay(day)) return NextResponse.json({ error: "تاريخ غير صالح" }, { status: 400 });
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length < 500 || bytes.length > 4 * 1024 * 1024 || bytes.subarray(0, 5).toString("latin1") !== "%PDF-") {
    return NextResponse.json({ error: "ملف PDF غير صالح أو أكبر من 4MB" }, { status: 400 });
  }
  try {
    const out = await uploadPrivateFile(env, { name: `bartika-daily-${day}.pdf`, bytes, mime: "application/pdf" });
    return NextResponse.json({ ok: true, ...out });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "تعذر الرفع" }, { status: 500 });
  }
}
