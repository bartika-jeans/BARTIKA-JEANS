import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

// A fresh install replays every bundled migration into an empty local database. That path only
// runs on a customer's machine, so a file that breaks it is invisible until the app refuses to
// start (2.0.1 was exactly that). This runs the real device database code over the real files.
describe("device migrations", () => {
  it("apply to an empty database the way a first launch does", () => {
    const run = spawnSync(
      process.execPath,
      ["scripts/verify-device-migrations.mjs", "supabase/migrations", "device/migrations"],
      { encoding: "utf8", timeout: 180_000 },
    );
    const output = `${run.stdout || ""}${run.stderr || ""}`;
    expect(output).toContain("OK:");
    expect(run.status).toBe(0);
  }, 200_000);
});
