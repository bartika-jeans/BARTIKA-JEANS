// One launch with a connection, then nothing: does the counter come away holding a block?
import fs from "node:fs";
import path from "node:path";

const P = process.env.DEVICE_PAYLOAD || "/tmp/x202/resources/app.asar.unpacked";
const dataDir = process.argv[2];
const cloudUrl = process.argv[3];
fs.mkdirSync(dataDir, { recursive: true });

const { startDb } = await import(`${P}/device/db.mjs`);
const { ensureDeviceToken, startSync } = await import(`${P}/device/sync.mjs`);
const { db } = await startDb(dataDir, "/tmp/bjm/supabase/migrations", "/tmp/bjm/device/migrations");

const configPath = path.join(dataDir, "cloud-sync.json");
fs.writeFileSync(configPath, JSON.stringify({ url: cloudUrl, device: path.basename(dataDir) }));
const cfg = await ensureDeviceToken({ configPath, dataDir, log: (m) => console.log("log:", m) });
console.log("registered:", Boolean(cfg && cfg.token));

const stop = startSync({ db, configPath, dataDir, log: (m) => console.log("sync:", m) });
await new Promise((r) => setTimeout(r, 9000));
const block = await db.query("select from_no, to_no, next_no, device_code from public.invoice_number_blocks");
console.log("block after one online launch:", JSON.stringify(block.rows));
if (typeof stop === "function") stop();
process.exit(0);
