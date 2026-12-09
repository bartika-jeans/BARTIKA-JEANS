import { startDb } from "./dbdiag.mjs";
import fs from "node:fs";
fs.rmSync("/tmp/devdata921", { recursive: true, force: true });
const { db } = await startDb("/tmp/devdata921", "/tmp/i921b/resources/app.asar.unpacked/supabase/migrations", "/tmp/i921b/resources/app.asar.unpacked/device/migrations");
console.log("1.9.21 SHIPPED MIGRATIONS APPLIED CLEAN");
process.exit(0);
