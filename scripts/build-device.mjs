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
process.exit(result.status ?? 1);
