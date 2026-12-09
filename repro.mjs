import { startDb } from "./dbdiag.mjs";
import fs from "node:fs";
fs.rmSync("/tmp/devdata", { recursive: true, force: true });
try {
  const { db } = await startDb("/tmp/devdata", "./supabase/migrations", "./device/migrations");
  console.log("OK");
  await db.close?.();
} catch (e) {
  console.error("REPRO ERROR:", e.message);
  process.exit(1);
}
