/**
 * Reading the backup ledger for the admin screen. The rule is the ledger's own: a night with no
 * row means the job never ran, a row with ok = false means it failed at the stage it names, and
 * only a row with ok = true means there is a file to download.
 */
export type BackupRun = {
  started_at: string | null;
  finished_at: string | null;
  ok: boolean | null;
  stage: string | null;
  error: string | null;
  bytes: number | null;
  public_id: string | null;
  source: string | null;
};

export type BackupSummary = {
  lastRun: BackupRun | null;
  lastSuccess: BackupRun | null;
  failed: boolean;
  never: boolean;
};

export function summariseRuns(runs: BackupRun[]): BackupSummary {
  const sorted = [...runs].sort((a, b) => (b.started_at || "").localeCompare(a.started_at || ""));
  const lastRun = sorted[0] ?? null;
  const lastSuccess = sorted.find((run) => run.ok === true && !!run.public_id) ?? null;
  return {
    lastRun,
    lastSuccess,
    failed: !!lastRun && lastRun.ok === false,
    never: !lastRun,
  };
}

/** backup_runs is newer than the generated database types, so its one read is typed here. */
export type RunsDb = {
  from(table: "backup_runs"): {
    select(columns: string): {
      order(column: string, options: { ascending: boolean }): {
        limit(count: number): PromiseLike<{ data: BackupRun[] | null; error: { message: string } | null }>;
      };
    };
  };
};
