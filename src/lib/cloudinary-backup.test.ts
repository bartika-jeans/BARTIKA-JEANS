import { afterEach, describe, expect, it, vi } from "vitest";
import { selectBackupsToPrune, uploadBackup } from "./cloudinary-backup";

const env = { cloudName: "demo", apiKey: "k", apiSecret: "s", folderMode: "dynamic" as const };

function nightly(count: number, start = Date.UTC(2026, 0, 1)) {
  // One file per night, oldest first, named the way the job names them.
  return Array.from({ length: count }, (_, i) => {
    const at = new Date(start + i * 86400000).toISOString();
    return {
      public_id: `bartika-jeans/backups/bartika-backup-${at.replace(/[-:.]/g, "")}.json.gz`,
      created_at: at,
    };
  });
}

function fake(opts: { unsigned: number; type?: string; existing?: { public_id: string; created_at: string }[] }) {
  const calls: { url: string; method: string }[] = [];
  const existing = opts.existing ?? [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string }) => {
      const method = init?.method || "GET";
      calls.push({ url, method });
      if (url.endsWith("/raw/upload"))
        return new Response(
          JSON.stringify({
            public_id: "bartika-jeans/backups/bartika-backup-new.json.gz",
            secure_url: "https://res.cloudinary.com/demo/raw/authenticated/v1/x.json.gz",
            type: opts.type ?? "authenticated",
          }),
          { status: 200 },
        );
      if (url.startsWith("https://res.cloudinary.com")) return new Response("no", { status: opts.unsigned });
      if (method === "DELETE") return new Response("{}", { status: 200 });
      return new Response(JSON.stringify({ resources: existing }), { status: 200 });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("selectBackupsToPrune", () => {
  it("keeps one copy per month behind the daily window and nothing older", () => {
    // Nights 1 March to 4 May: three calendar months, one file a night.
    const files = nightly(65, Date.UTC(2026, 2, 1));
    const prune = selectBackupsToPrune(files, { keepDaily: 10, keepMonthly: 2 });
    const kept = files.filter((f) => !prune.includes(f)).map((f) => f.created_at.slice(0, 10));
    // Newest 10 nights (25 April - 4 May), then the newest file of the two older months.
    expect(kept).toContain("2026-05-04");
    expect(kept).toContain("2026-04-24");
    expect(kept).toContain("2026-03-31");
    expect(kept).not.toContain("2026-04-23");
    expect(kept).not.toContain("2026-03-30");
    expect(prune).toHaveLength(65 - 12);
  });

  it("stops at twelve monthly copies however long the history", () => {
    // Two years of monthly files, plus one recent night.
    const files = Array.from({ length: 24 }, (_, i) => ({
      public_id: `bartika-jeans/backups/bartika-backup-m${i}.json.gz`,
      created_at: new Date(Date.UTC(2025, i, 15)).toISOString(),
    }));
    const prune = selectBackupsToPrune(files, { keepDaily: 1, keepMonthly: 12 });
    expect(files.length - prune.length).toBe(13);
  });

  it("deletes nothing while the folder is inside the daily window", () => {
    const files = nightly(30);
    expect(selectBackupsToPrune(files)).toHaveLength(0);
    expect(selectBackupsToPrune(nightly(29))).toHaveLength(0);
  });
});

describe("uploadBackup", () => {
  it("keeps the newest 30 and deletes the rest", async () => {
    // 35 nights from 1 January: the newest 30 end at 6 January, so 1-5 January fall outside the
    // daily window. They are all January, so exactly one of them survives as the month's copy.
    const files = nightly(35);
    const calls = fake({ unsigned: 401, existing: files });
    const r = await uploadBackup(env, '{"a":1}');
    expect(r.privateOk).toBe(true);
    expect(r.deleted).toBe(4);
    expect(r.kept).toBe(31);
    const del = calls.filter((c) => c.method === "DELETE");
    expect(del.length).toBe(1);
    expect(del[0].url).toContain("/resources/raw/authenticated");
    const deletedIds = decodeURIComponent(del[0].url);
    for (const gone of files.slice(0, 4)) expect(deletedIds).toContain(gone.public_id);
    // The 5 January copy is the January survivor: kept, never deleted.
    expect(deletedIds).not.toContain(files[4].public_id);
    expect(deletedIds).not.toContain(files[34].public_id);
  });
  it("deletes the file and fails if the unsigned URL is not refused", async () => {
    const calls = fake({ unsigned: 200 });
    await expect(uploadBackup(env, "{}")).rejects.toThrow();
    expect(calls.some((c) => c.method === "DELETE")).toBe(true);
  });
  it("refuses a non-authenticated upload", async () => {
    fake({ unsigned: 401, type: "upload" });
    await expect(uploadBackup(env, "{}")).rejects.toThrow();
  });
});
