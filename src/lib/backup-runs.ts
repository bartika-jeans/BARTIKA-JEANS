/**
 * The backup ledger. Every attempt writes a row here, because a backup that fails silently is
 * worse than no backup: a night with no row means the job never ran, and a row with ok = false
 * carries the stage and the table that stopped it.
 *
 * backup_runs is newer than the generated database types, so the two calls this module needs are
 * typed here instead of regenerating the whole file.
 */
type Ledger = {
  from(table: "backup_runs"): {
    insert(row: Record<string, unknown>): { select(columns: string): { maybeSingle(): PromiseLike<{ data: { id?: string } | null }> } };
    update(row: Record<string, unknown>): { eq(column: string, value: string): PromiseLike<unknown> };
  };
};

export type RunSource = "manual" | "cron";

export function openRun(client: unknown, source: RunSource) {
  const db = client as Ledger;
  return db.from("backup_runs").insert({ source, stage: "start" }).select("id").maybeSingle();
}

export function closeRun(client: unknown, runId: string | null, patch: Record<string, unknown>) {
  if (!runId) return Promise.resolve(null);
  const db = client as Ledger;
  return db.from("backup_runs").update({ finished_at: new Date().toISOString(), ...patch }).eq("id", runId);
}

/** buildBackupJson names the table it failed on ("table: reason"), so the ledger can say which. */
export function tableFromError(message: string): string | null {
  return /^([a-z_]+): /.exec(message)?.[1] ?? null;
}
