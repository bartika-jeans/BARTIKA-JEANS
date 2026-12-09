import { startDb } from "./dbdiag.mjs";
import fs from "node:fs";
fs.rmSync("/tmp/devdata2", { recursive: true, force: true });
const { db } = await startDb("/tmp/devdata2", "/tmp/i201/resources/app.asar.unpacked/supabase/migrations", "/tmp/i201/resources/app.asar.unpacked/device/migrations");
console.log("SHIPPED MIGRATIONS APPLIED CLEAN");
process.exit(0);
