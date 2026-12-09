#!/usr/bin/env node
/**
 * Applies a set of migration files to a brand-new PGlite database through the same code the
 * device app uses at first launch (device/db.mjs), then exits.
 *
 * The device replays every migration from scratch on a new machine, so a file that the cloud
 * applied months ago can still kill startup here. This is the check that catches it:
 *
 *   node scripts/verify-device-migrations.mjs supabase/migrations device/migrations
 *   node scripts/verify-device-migrations.mjs /path/to/extracted/resources/app.asar.unpacked/supabase/migrations \
 *                                              /path/to/extracted/resources/app.asar.unpacked/device/migrations
 *
 * A failure prints the file and the database error. Exit code 1 means the build would not start.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startDb } from "../device/db.mjs";

const dirs = process.argv.slice(2);
if (!dirs.length) {
  console.error("usage: verify-device-migrations.mjs <migrationsDir> [deviceMigrationsDir]");
  process.exit(2);
}
for (const dir of dirs) {
  if (!fs.existsSync(dir)) {
    console.error(`missing migrations dir: ${dir}`);
    process.exit(2);
  }
}
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "device-migrations-"));
try {
  const { db } = await startDb(dataDir, dirs[0], dirs[1]);
  const { rows } = await db.query("select count(*)::int as n from _device.migrations");
  console.log(`OK: ${rows[0].n} migrations applied to an empty database`);
  await db.close?.();
  process.exit(0);
} catch (e) {
  console.error(`FAILED: ${e && e.message ? e.message : e}`);
  process.exit(1);
} finally {
  fs.rmSync(dataDir, { recursive: true, force: true });
}
