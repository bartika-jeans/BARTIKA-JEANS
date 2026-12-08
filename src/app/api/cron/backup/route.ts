import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { buildBackupJson, type Client } from "@/lib/backup";
import { cloudinaryEnv, uploadBackup } from "@/lib/cloudinary-backup";
import { closeRun as closeRunRow, openRun as openRunRow, tableFromError } from "@/lib/backup-runs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request: Request, secret: string) {
  const given = Buffer.from(request.headers.get("authorization") || "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

// Nightly job called by Vercel Cron. Refuses to run unless CRON_SECRET and the service role key are set.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const env = cloudinaryEnv();
  // A cron invocation this route turns away leaves no trace unless the refusal is written down,
  // and then "no row" reads the same as "the job never fired". So a request that carries the
  // platform's own cron header gets a row even when the checks below stop it.
  const fromCron =
    request.headers.get("x-vercel-cron") !== null || request.headers.get("x-vercel-cron-schedule") !== null;
  const preflight = async (error: string) => {
    if (!fromCron || !url || !serviceKey) return;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await openRunRow(admin, "cron");
    await closeRunRow(admin, data?.id ?? null, { ok: false, stage: "preflight", error });
  };
  if (!secret || !serviceKey || !url || !env) {
    const missing = [!secret && "CRON_SECRET", !serviceKey && "SUPABASE_SERVICE_ROLE_KEY", !url && "NEXT_PUBLIC_SUPABASE_URL", !env && "CLOUDINARY"].filter(Boolean).join(", ");
    await preflight(`متغيرات البيئة ناقصة: ${missing}`);
    return NextResponse.json({ error: "النسخ الليلي غير مفعّل: متغيرات البيئة ناقصة" }, { status: 503 });
  }
  if (!authorized(request, secret)) {
    await preflight("رفض التصريح: الترويسة لا تطابق CRON_SECRET");
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }
  // Report which stage is stuck instead of letting the platform kill the request silently at 60s.
  let stage = "start";
  let runId: string | null = null;
  const started = Date.now();
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // A run that leaves no row is indistinguishable from a job that never fired, so the row is
  // written before any work starts and finished whatever the outcome.
  const openRun = async () => {
    const { data } = await openRunRow(admin, "cron");
    runId = data?.id ?? null;
  };
  const closeRun = async (patch: Record<string, unknown>) => {
    await closeRunRow(admin, runId, patch);
  };

  const work = async () => {
    await openRun();
    stage = "read-tables";
    try {
      const { body, counts } = await buildBackupJson(admin as unknown as Client);
      const readMs = Date.now() - started;
      stage = "upload";
      const result = await uploadBackup(env, body);
      await closeRun({ ok: true, stage: "done", bytes: result.bytes, public_id: result.publicId });
      return NextResponse.json({ ok: true, publicId: result.publicId, bytes: result.bytes, deleted: result.deleted, kept: result.kept, readMs, totalMs: Date.now() - started, counts });
    } catch (error) {
      const message = error instanceof Error ? error.message : "تعذر النسخ";
      // buildBackupJson names the table it failed on ("table: reason"), so the row says which one.
      const tableName = tableFromError(message);
      await closeRun({ ok: false, stage, table_name: tableName, error: message });
      throw error;
    }
  };

  const guard = new Promise<Response>((resolve) =>
    setTimeout(async () => {
      await closeRun({ ok: false, stage, error: `انتهت المهلة عند ${stage} بعد ${Date.now() - started} مللي ثانية` });
      resolve(NextResponse.json({ error: "انتهت المهلة", stage, ms: Date.now() - started }, { status: 504 }));
    }, 50_000),
  );
  try {
    return await Promise.race([work(), guard]);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "تعذر النسخ" }, { status: 500 });
  }
}
