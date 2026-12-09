import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The device database replays every migration file from scratch on first launch, in one
// simple-query message. A dollar-quoted body whose closing tag has no semicolon swallows the
// next statement and the app dies at startup with «syntax error at or near "CREATE"».
// The cloud never noticed: the migration had already been applied before the file was edited.
const DIRS = ["supabase/migrations", "device/migrations"];

function files(): string[] {
  return DIRS.flatMap((dir) => {
    try {
      return readdirSync(dir)
        .filter((f) => f.endsWith(".sql"))
        .sort()
        .map((f) => join(dir, f));
    } catch {
      return [];
    }
  });
}

describe("migration files", () => {
  it("closes every dollar-quoted body with a semicolon", () => {
    const broken: string[] = [];
    for (const file of files()) {
      const sql = readFileSync(file, "utf8");
      let open: string | null = null;
      for (const match of sql.matchAll(/\$([A-Za-z_]\w*)?\$/g)) {
        const tag = match[0];
        if (open === null) {
          open = tag;
          continue;
        }
        if (tag !== open) continue;
        open = null;
        const after = sql.slice((match.index ?? 0) + tag.length, (match.index ?? 0) + tag.length + 8);
        if (!after.trimStart().startsWith(";")) {
          const line = sql.slice(0, match.index ?? 0).split("\n").length;
          broken.push(`${file}:${line} closing ${tag} is not followed by ;`);
        }
      }
    }
    expect(broken).toEqual([]);
  });
});
