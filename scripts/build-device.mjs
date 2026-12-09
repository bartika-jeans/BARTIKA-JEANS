// Builds the device bundle. The whole point: the app must be compiled against the
// LOCAL stack, not the cloud. Next inlines NEXT_PUBLIC_* at build time, so passing
// these only at runtime (as the shell used to) does nothing - they have to be here.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { anonKey } from "../device/config.mjs";

const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
const env = {
  ...process.env,
  DEVICE_LOCAL: "1",
  NEXT_PUBLIC_DEVICE_MODE: "1",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3100",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey(),
};
delete env.SUPABASE_SERVICE_ROLE_KEY;
const result = spawnSync(process.execPath, [nextBin, "build"], { env, stdio: "inherit" });
if ((result.status ?? 1) !== 0) process.exit(result.status ?? 1);

// output: "standalone" emits a server.js that does NOT carry .next/static or public/.
// Without them the app boots and serves pages with no CSS, no icons and no manifest.
import fs from "node:fs";
const root = process.cwd();
const standalone = path.join(root, ".next", "standalone");
if (!fs.existsSync(path.join(standalone, "server.js"))) {
  console.error("[build:device] .next/standalone/server.js is missing; the device bundle cannot start.");
  process.exit(1);
}
for (const [from, to] of [
  [path.join(root, ".next", "static"), path.join(standalone, ".next", "static")],
  [path.join(root, "public"), path.join(standalone, "public")],
]) {
  if (!fs.existsSync(from)) { console.error(`[build:device] missing source folder ${from}`); process.exit(1); }
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
  console.log(`[build:device] ${path.relative(root, to)} <- ${fs.readdirSync(to).length} entries`);
}
process.exit(0);
