// The sync half, in one process: the stand-in cloud and the device share this process, so there
// is no child to spawn and nothing buffered. Labelled for what it is: the embedded database and
// a stand-in cloud, not a real one.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

const P = process.env.DEVICE_PAYLOAD || "/tmp/x202/resources/app.asar.unpacked";
const workDir = process.argv[2] || "/tmp/h/syncpass";
const port = Number(process.argv[3] || 4180);
fs.rmSync(workDir, { recursive: true, force: true });
fs.mkdirSync(workDir, { recursive: true });

process.env.BARTIKA_DB_PORT = "5435";
const { startStub } = await import("./cloud-stub.mjs");
const stub = await startStub({ dataDir: path.join(workDir, "cloud"), port });
delete process.env.BARTIKA_DB_PORT;
console.log("stand-in cloud up on", port);

const { startDb } = await import(`${P}/device/db.mjs`);
const { ensureDeviceToken, startSync } = await import(`${P}/device/sync.mjs`);
const deviceDir = path.join(workDir, "device");
fs.mkdirSync(deviceDir, { recursive: true });
const { db } = await startDb(deviceDir, "/tmp/bjm/supabase/migrations", "/tmp/bjm/device/migrations");

const UID = "11111111-1111-1111-1111-111111111111";
const PID = "22222222-2222-2222-2222-222222222222";
const VID = "33333333-3333-3333-3333-333333333333";
await db.query(`insert into auth.users(id,email) values($1,$2) on conflict (id) do nothing`, [UID, "t@t.t"]);
await db.query(`update public.profiles set role='admin', is_active=true, max_discount_percent=100 where id=$1`, [UID]);
await db.query(`insert into public.products(id,name,sku,category,sale_price,is_active) values($1,'تيشيرت','SKU-1','t',500,true) on conflict (id) do nothing`, [PID]);
await db.query(`insert into public.product_variants(id,product_id,barcode) values($1,$2,'BC-1') on conflict (id) do nothing`, [VID, PID]);
await db.query(`insert into public.inventory(variant_id,quantity) values($1,10000) on conflict (variant_id) do nothing`, [VID]);
await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: UID, role: "authenticated" })]);

const configPath = path.join(deviceDir, "cloud-sync.json");
fs.writeFileSync(configPath, JSON.stringify({ url: `http://127.0.0.1:${port}`, device: "sync-test" }));
const cfg = await ensureDeviceToken({ configPath, dataDir: deviceDir, log: (m) => console.log("device:", m) });
console.log("registered:", Boolean(cfg && cfg.token));

const stop = startSync({ db, configPath, dataDir: deviceDir, log: (m) => console.log("sync:", m) });
await new Promise((r) => setTimeout(r, 9000));
const block = await db.query("select from_no, to_no, next_no from public.invoice_number_blocks");
console.log("block:", JSON.stringify(block.rows));

const numbers = [];
for (let i = 0; i < 3; i++) {
  const r = await db.query("select public.create_sale($1,$2::jsonb,$3::jsonb,0,null,null,null,null) as s", [
    randomUUID(), JSON.stringify([{ variant_id: VID, quantity: 1 }]), JSON.stringify([{ method: "cash", amount: 500 }]),
  ]);
  numbers.push(Number(r.rows[0].s.invoice_number));
}
console.log("sold offline:", numbers);

const before = await db.query("select count(*)::int n from public.device_outbox");
await new Promise((r) => setTimeout(r, 22000));
const after = await db.query("select count(*)::int n from public.device_outbox");
const cloudSales = await stub.db.query("select count(*)::int n from public.sales").catch(() => ({ rows: [{ n: "n/a" }] }));
console.log(JSON.stringify({
  outbox_before: before.rows[0].n,
  outbox_after: after.rows[0].n,
  cloud_sales: cloudSales.rows[0].n,
  cloud_sales_numbers: (await stub.db.query("select invoice_number from public.sales order by invoice_number").catch(() => ({ rows: [] }))).rows.map((r) => Number(r.invoice_number)),
}));
if (typeof stop === "function") stop();
process.exit(0);
