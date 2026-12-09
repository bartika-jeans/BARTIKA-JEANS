import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { buildBackupJson, type Client } from "@/lib/backup";
import { cloudinaryEnv, uploadBackup } from "@/lib/cloudinary-backup";
import { closeRun as closeRunRow, openRun as openRunRow, tableFromError } from "@/lib/backup-runs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Admin-only "backup now": builds the full export and stores a private copy in Cloudinary.
export async function POST() {
  const { supabase } = await requireAdmin();
  const env = cloudinaryEnv();
  if (!env) {
    return NextResponse.json({ error: "إعدادات Cloudinary غير مكتملة على الخادم" }, { status: 503 });
  }
  // Same ledger as the nightly job: every attempt leaves a row, so a silent failure is impossible.
  const { data: run } = await openRunRow(supabase, "manual");
  const runId = run?.id ?? null;
  const closeRun = async (patch: Record<string, unknown>) => {
    await closeRunRow(supabase, runId, patch);
  };

  try {
    const { body, counts, skipped } = await buildBackupJson(supabase as unknown as Client);
    const result = await uploadBackup(env, body);
    await closeRun({ ok: true, stage: "done", bytes: result.bytes, public_id: result.publicId });
    return NextResponse.json({ ok: true, ...result, counts, skipped }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "تعذر أخذ النسخة";
    const tableName = tableFromError(message);
    await closeRun({ ok: false, stage: "read-tables", table_name: tableName, error: message });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
