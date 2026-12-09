import { describe, expect, it } from "vitest";
import { summariseRuns } from "./backup-status";

const run = (patch: Partial<Parameters<typeof summariseRuns>[0][number]>) => ({
  started_at: "2026-12-01T02:00:00Z",
  finished_at: "2026-12-01T02:00:20Z",
  ok: true,
  stage: "done",
  error: null,
  bytes: 1024,
  public_id: "bartika-jeans/backups/a.json.gz",
  source: "cron",
  ...patch,
});

describe("summariseRuns", () => {
  it("treats an empty ledger as never backed up", () => {
    expect(summariseRuns([])).toEqual({ lastRun: null, lastSuccess: null, failed: false, never: true });
  });

  it("keeps the newest success even when a later run failed", () => {
    const summary = summariseRuns([
      run({ started_at: "2026-12-02T02:00:00Z", ok: false, stage: "read-tables", error: "sales: timeout", public_id: null }),
      run({ started_at: "2026-12-01T02:00:00Z" }),
    ]);
    expect(summary.failed).toBe(true);
    expect(summary.lastSuccess?.started_at).toBe("2026-12-01T02:00:00Z");
  });

  it("is not a failure when the newest run succeeded", () => {
    const summary = summariseRuns([run({ started_at: "2026-12-02T02:00:00Z" }), run({ started_at: "2026-12-01T02:00:00Z" })]);
    expect(summary.failed).toBe(false);
    expect(summary.lastSuccess?.started_at).toBe("2026-12-02T02:00:00Z");
  });
});
