// Device orchestrator: boots the whole local stack and the Next.js app.
//   PGlite (data dir) -> postgres socket 5433 -> PostgREST 3001
//   device server (auth) -> 3002
//   Next.js -> 3100, proxying /rest/v1 -> PostgREST and /auth/v1 -> device server
// The app only ever talks to http://127.0.0.1:3100, exactly like it talks to one
// Supabase URL in production.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { startDb } from "./db.mjs";
import { seedIfEmpty } from "./seed.mjs";
import { startDeviceServer } from "./server.mjs";
import { HOST, NEXT_PORT, POSTGREST_PORT, PGLITE_PORT, JWT_SECRET, anonKey } from "./config.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = process.env.DEVICE_DATA_DIR || path.join(ROOT, ".device-data");
const MIGRATIONS_DIR = path.join(ROOT, "supabase", "migrations");

function requirePostgrest() {
  if (fs.existsSync(POSTGREST_BIN)) return;
  console.error(`[device] PostgREST binary not found at ${POSTGREST_BIN}.
  Download postgrest-v12.2.3 for your system from
    https://github.com/PostgREST/postgrest/releases/tag/v12.2.3
  and put the executable at device/bin/postgrest (postgrest.exe on Windows),
  or point POSTGREST_BIN at it.`);
  process.exit(1);
}

function requireDeviceBuild() {
  let hasProxy = false;
  const dirs = [path.join(ROOT, ".next"), path.join(ROOT, ".next", "standalone", ".next")];
  for (const dir of dirs) {
    for (const name of ["routes-manifest.json", "required-server-files.json"]) {
      try {
        const cfg = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
        if (JSON.stringify(cfg).includes("/rest/v1")) { hasProxy = true; }
      } catch { /* try the next file */ }
      if (hasProxy) break;
    }
    if (hasProxy) break;
  }
  if (hasProxy) return;
  console.error(`[device] this .next build has no local REST proxy, so the app cannot reach the database.
  Build it with:  npm run build:device   (it sets DEVICE_LOCAL=1)
  then start the stack again with DEVICE_NEXT_START=1.`);
  process.exit(1);
}

const POSTGREST_BIN = process.env.POSTGREST_BIN || path.join(__dirname, "bin", process.platform === "win32" ? "postgrest.exe" : "postgrest");

async function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  requirePostgrest();
  if (process.env.DEVICE_NEXT_START === "1") requireDeviceBuild();

  const { db } = await startDb(DATA_DIR, MIGRATIONS_DIR);
  // shop build only: the installer carries the shop's real data and it loads once here.
  const seedFile = process.env.DEVICE_SEED_FILE || path.join(__dirname, "seed", "shop-seed.json");
  const seed = await seedIfEmpty(db, seedFile, DATA_DIR);
  if (seed.seeded) console.log(`[device] seeded real shop data: ${Object.entries(seed.loaded).map(([t, n]) => t + "=" + n).join(", ")}`);
  if (seed.skipped?.length) console.log(`[device] seed skipped: ${seed.skipped.join("; ")}`);
  await startDeviceServer(db, DATA_DIR);

  const conf = [
    `db-uri = "postgres://authenticator@${HOST}:${PGLITE_PORT}/postgres?sslmode=disable"`,
    `db-schemas = "public"`,
    `db-anon-role = "anon"`,
    `db-pool = 1`,
    // PGlite keeps one session; named prepared statements collide across requests.
    `db-prepared-statements = false`,
    // pglite-socket does not support LISTEN/NOTIFY; the schema is fixed at build
    // time, so the cache is loaded once at startup and the listener stays off.
    `db-channel-enabled = false`,
    `jwt-secret = "${JWT_SECRET}"`,
    `server-port = ${POSTGREST_PORT}`,
  ].join("\n");
  const confPath = path.join(DATA_DIR, "postgrest.conf");
  fs.writeFileSync(confPath, conf);

  const postgrest = spawn(POSTGREST_BIN, [confPath], { stdio: ["ignore", "pipe", "pipe"] });
  postgrest.stdout.on("data", (d) => process.stdout.write(`[postgrest] ${d}`));
  postgrest.stderr.on("data", (d) => process.stdout.write(`[postgrest] ${d}`));
  postgrest.on("exit", (code) => {
    console.error(`[postgrest] exited with code ${code}; stopping the stack`);
    process.exit(code || 1);
  });

  const env = {
    ...process.env,
    DEVICE_LOCAL: "1",
    LICENCE_ENFORCE: process.env.LICENCE_ENFORCE ?? "0",
    NEXT_PUBLIC_SUPABASE_URL: `http://${HOST}:${NEXT_PORT}`,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey(),
  };
  // The device build compiles with output: "standalone", and Next refuses to promise that
  // `next start` works on such a build. Start the emitted server.js instead; it takes PORT
  // and HOSTNAME, and build:device copies .next/static and public/ next to it.
  const standaloneServer = path.join(ROOT, ".next", "standalone", "server.js");
  const useStandalone = process.env.DEVICE_NEXT_START === "1" && fs.existsSync(standaloneServer);
  const nextArgs = process.env.DEVICE_NEXT_START === "1"
    ? (useStandalone ? [standaloneServer] : ["start", "-p", String(NEXT_PORT), "-H", HOST])
    : ["dev", "-p", String(NEXT_PORT), "-H", HOST];
  const nextBin = useStandalone ? process.execPath : path.join(ROOT, "node_modules", ".bin", "next");
  const nextEnv = useStandalone ? { ...env, PORT: String(NEXT_PORT), HOSTNAME: HOST } : env;
  if (process.env.DEVICE_NEXT_START === "1") {
    console.log(`[device] app: ${useStandalone ? "standalone server.js" : "next start (no standalone bundle found)"}`);
  }
  const next = spawn(nextBin, nextArgs, { cwd: ROOT, env: nextEnv, stdio: ["ignore", "pipe", "pipe"] });
  next.stdout.on("data", (d) => process.stdout.write(`[next] ${d}`));
  next.stderr.on("data", (d) => process.stdout.write(`[next] ${d}`));
  next.on("exit", (code) => {
    console.error(`[next] exited with code ${code}; stopping the stack`);
    process.exit(code || 1);
  });

  console.log(`[device] stack up. Open http://${HOST}:${NEXT_PORT}/dashboard`);
}

const shutdown = () => process.exit(0);
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

main().catch((error) => {
  console.error("[device] fatal:", error);
  process.exit(1);
});
