import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/auth";
import { SUPERSEDED_ARTIFACTS, isApprovedForRemoval } from "@/lib/storage-tidy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BUCKETS = ["bartika-private", "downloads"] as const;

async function inventory(admin: SupabaseClient) {
  const files: { bucket: string; name: string; bytes: number }[] = [];
  for (const bucket of BUCKETS) {
    const { data } = await admin.storage.from(bucket).list("", { limit: 1000 });
    for (const row of data || []) {
      const size = Number((row.metadata as { size?: number } | null)?.size ?? 0);
      files.push({ bucket, name: row.name, bytes: size });
    }
  }
  return files;
}

/**
 * Removes the superseded installers the owner approved, and nothing else.
 *
 * Storage objects have no delete policy for anyone but the service role, so this runs server-side
 * with the service key after the admin check. The allowlist lives in src/lib/storage-tidy.ts: a
 * name that is not on it is reported as kept, never deleted. GET reports what would go, so the
 * plan can be read before anything is removed.
 */
export async function GET() {
  await requireAdmin();
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return NextResponse.json({ error: "مفتاح الخدمة غير متاح على الخادم" }, { status: 503 });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const files = await inventory(admin);
  const planned = files.filter((f) => isApprovedForRemoval(f.bucket, f.name));
  return NextResponse.json(
    {
      ok: true,
      dryRun: true,
      totalBytes: files.reduce((sum, f) => sum + f.bytes, 0),
      approvedCount: SUPERSEDED_ARTIFACTS.length,
      planned,
      plannedBytes: planned.reduce((sum, f) => sum + f.bytes, 0),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST() {
  await requireAdmin();
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return NextResponse.json({ error: "مفتاح الخدمة غير متاح على الخادم" }, { status: 503 });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const before = await inventory(admin);
  const planned = before.filter((f) => isApprovedForRemoval(f.bucket, f.name));
  const removed: string[] = [];
  const failed: { name: string; error: string }[] = [];
  for (const bucket of BUCKETS) {
    const names = planned.filter((f) => f.bucket === bucket).map((f) => f.name);
    if (!names.length) continue;
    const { error } = await admin.storage.from(bucket).remove(names);
    if (error) {
      for (const name of names) failed.push({ name: `${bucket}/${name}`, error: error.message });
      continue;
    }
    for (const name of names) removed.push(`${bucket}/${name}`);
  }

  const after = await inventory(admin);
  return NextResponse.json(
    {
      ok: failed.length === 0,
      removed,
      failed,
      bytesBefore: before.reduce((sum, f) => sum + f.bytes, 0),
      bytesAfter: after.reduce((sum, f) => sum + f.bytes, 0),
      kept: after.map((f) => `${f.bucket}/${f.name}`).sort(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
