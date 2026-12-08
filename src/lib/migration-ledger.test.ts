/**
 * Pins the migration ledger. Every SQL file in supabase/migrations must have a row in
 * supabase_migrations.schema_migrations on the live database, and that row set is recorded in
 * supabase/migrations.applied.json.
 *
 * Without this pin a migration can sit in the tree looking applied while the database never ran
 * it, which is how a column ends up missing in production while the code already selects it. The
 * reverse also matters: a version in the database that no file in the tree explains cannot be
 * reviewed or replayed.
 *
 * So when you add a migration: apply it, then add its version to the manifest in the same commit.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type Manifest = { project: string; table: string; recorded_at: string; versions: string[] };

const root = process.cwd();
const migrationsDir = join(root, "supabase", "migrations");
const manifest = JSON.parse(readFileSync(join(root, "supabase", "migrations.applied.json"), "utf8")) as Manifest;

const files = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort();
const fileVersions = files.map((name) => name.slice(0, 14));

describe("migration ledger", () => {
  it("names every migration with its timestamp, sequence and a lowercase name", () => {
    const wrong = files.filter((name) => !/^\d{14}_\d{4}_[a-z0-9_]+\.sql$/.test(name));
    expect(wrong).toEqual([]);
  });

  it("carries each version once", () => {
    expect(new Set(fileVersions).size).toBe(fileVersions.length);
  });

  it("records exactly the versions the tree carries", () => {
    const missing = fileVersions.filter((version) => !manifest.versions.includes(version));
    const extra = manifest.versions.filter((version) => !fileVersions.includes(version));
    expect({ missing, extra }).toEqual({ missing: [], extra: [] });
  });

  it("says which database the rows were read from", () => {
    expect(manifest.table).toBe("supabase_migrations.schema_migrations");
    expect(manifest.project).toMatch(/^[a-z]{20}$/);
    expect(manifest.recorded_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });
});
