import { describe, expect, it } from "vitest";
import { BACKUP_KEEP_DAILY, BACKUP_KEEP_MONTHLY, selectBackupsToPrune } from "./cloudinary-backup";

const file = (day: string, i = 0) => ({
  public_id: `bartika-jeans/backups/bartika-backup-${day}-${i}.json.gz`,
  created_at: `${day}T02:00:00Z`,
});

/** One file per day, walking back from 2026-12-08. */
const daily = (count: number) =>
  Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(2026, 11, 8) - i * 86400000);
    return file(d.toISOString().slice(0, 10), i);
  });

describe("backup retention", () => {
  it("keeps everything while there is less than a month of files", () => {
    expect(selectBackupsToPrune(daily(5))).toEqual([]);
    expect(selectBackupsToPrune(daily(BACKUP_KEEP_DAILY))).toEqual([]);
  });

  it("keeps the newest 30 outright and one per month behind them", () => {
    const files = daily(120); // four months of nightly files
    const pruned = selectBackupsToPrune(files);
    const kept = files.filter((f) => !pruned.some((p) => p.public_id === f.public_id));
    // 30 daily plus at most one per month for the months behind them.
    expect(kept.length).toBeLessThanOrEqual(BACKUP_KEEP_DAILY + BACKUP_KEEP_MONTHLY);
    expect(kept.length).toBeGreaterThanOrEqual(BACKUP_KEEP_DAILY);
    // The monthly keep is exactly one file for each of the remaining months.
    const monthly = kept.filter((f) => !files.slice(0, BACKUP_KEEP_DAILY).some((d) => d.public_id === f.public_id));
    const months = new Set(monthly.map((f) => f.created_at.slice(0, 7)));
    expect(monthly.length).toBe(months.size);
    expect(months.size).toBeLessThanOrEqual(BACKUP_KEEP_MONTHLY);
  });

  it("never prunes the newest file, whatever the dates look like", () => {
    const files = [...daily(200), file("2030-01-01", 99)];
    const pruned = selectBackupsToPrune(files).map((f) => f.public_id);
    expect(pruned).not.toContain("bartika-jeans/backups/bartika-backup-2030-01-01-99.json.gz");
  });

  it("caps the monthly window, so a decade of files keeps 30 plus 12", () => {
    const files = daily(3650);
    const pruned = selectBackupsToPrune(files);
    expect(files.length - pruned.length).toBe(BACKUP_KEEP_DAILY + BACKUP_KEEP_MONTHLY);
  });
});
