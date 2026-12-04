/**
 * Nightly BARTIKA backup and daily reports, written to the private Supabase Storage bucket
 * "bartika-backups". Scheduled by .github/workflows/nightly-backup.yml, so it needs no Vercel
 * configuration and no third-party account: only the Supabase URL and service role key.
 */
import { createClient } from "@supabase/supabase-js";
import { buildBackupJson, type Client } from "../../src/lib/backup";
import { dayWorkbook, runningWorkbook, XLSX_MIME } from "../../src/lib/report-files";
import type { DbClient } from "../../src/lib/daily-export";
import { cairoToday } from "../../src/lib/day-range";

const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/+$/, "");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const bucket = process.env.BACKUP_BUCKET || "bartika-backups";
const keep = Number(process.env.BACKUP_KEEP || 30);
const backupPrefix = "backups";
const reportPrefix = "reports";

if (!url || !key) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = { Authorization: `Bearer ${key}`, "cache-control": "no-store" };

async function upload(path: string, body: Buffer | string, contentType: string) {
  const res = await fetch(`${url}/storage/v1/object/${bucket}/${path}`, {
    method: "POST",
    headers: { ...headers, "Content-Type": contentType, "x-upsert": "true" },
    body: typeof body === "string" ? body : new Uint8Array(body)
  });
  if (!res.ok) throw new Error(`upload ${path} failed: ${res.status} ${await res.text()}`);
  console.log(`uploaded ${path}`);
}

async function list(prefix: string): Promise<{ name: string; created_at?: string }[]> {
  const res = await fetch(`${url}/storage/v1/object/list/${bucket}`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ prefix, limit: 1000, sortBy: { column: "name", order: "asc" } })
  });
  if (!res.ok) throw new Error(`list ${prefix} failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as { name: string }[];
}

async function remove(paths: string[]) {
  if (!paths.length) return;
  const res = await fetch(`${url}/storage/v1/object/${bucket}`, {
    method: "DELETE",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: paths })
  });
  if (!res.ok) throw new Error(`delete failed: ${res.status} ${await res.text()}`);
  console.log(`pruned ${paths.length} old backups`);
}

async function main() {
  const today = cairoToday();
  const day = cairoToday(new Date(Date.now() - 6 * 3600 * 1000)); // just after Cairo midnight this is the day that ended

  const backup = await buildBackupJson(admin as unknown as Client);
  await upload(`${backupPrefix}/bartika-backup-${today}.json`, backup.body, "application/json");
  console.log(`backup counts ${JSON.stringify(backup.counts)}`);

  const db = admin as unknown as DbClient;
  // dayWorkbook returns the workbook bytes directly; runningWorkbook returns { bytes, since }.
  const dayBytes = await dayWorkbook(db, day);
  if (!dayBytes.length) throw new Error(`daily workbook for ${day} came out empty`);
  await upload(`${reportPrefix}/bartika-daily-${day}.xlsx`, dayBytes, XLSX_MIME);

  const running = await runningWorkbook(db, cairoToday());
  await upload(`${reportPrefix}/bartika-running.xlsx`, running.bytes, XLSX_MIME);

  const backups = (await list(backupPrefix)).map((f) => f.name).filter((n) => /^bartika-backup-.*\.json$/.test(n)).sort();
  const stale = backups.slice(0, Math.max(0, backups.length - keep)).map((n) => `${backupPrefix}/${n}`);
  await remove(stale);

  console.log(JSON.stringify({ ok: true, day, today, backups: backups.length, pruned: stale.length }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exit(1);
});
