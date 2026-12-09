// The sync protocol, driven by the device's real sync worker against an in-process mock.
// Labelled for what it is: a protocol test against a mock, not a real cloud.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

const P = process.env.DEVICE_PAYLOAD || "/tmp/x202/resources/app.asar.unpacked";
const workDir = process.argv[2] || "/tmp/h/proto";
const port = Number(process.argv[3] || 4190);
fs.rmSync(workDir, { recursive: true, force: true });
fs.mkdirSync(workDir, { recursive: true });
process.env.BARTIKA_DB_PORT = "5436";

const requests = [];
const seen = new Map(); // entity_id -> first seq that carried it
let rejectEntity = null;
let blockCursor = 1;

const server = http.createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  const payload = body ? JSON.parse(body) : {};
  const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
  if (req.url === "/api/device/register") return send(200, { ok: true, token: "mock_token" });
  if (req.url === "/api/device/invoice-block") {
    const from = blockCursor, to = blockCursor + 4;
    blockCursor += 5;
    return send(200, { device_code: payload.device_code, from_no: from, to_no: to, next_no: from });
  }
  if (req.url === "/api/device/invoice-block/release") return send(200, { released: 0 });
  if (req.url === "/api/device/sync") {
    const batch = Array.isArray(payload.batch) ? payload.batch : [];
    requests.push({ at: Date.now(), seqs: batch.map((r) => Number(r.seq)), entities: batch.map((r) => r.entity_id) });
    const applied = [];
    const errors = [];
    for (const row of batch) {
      if (rejectEntity && row.entity_id === rejectEntity) {
        errors.push({ seq: Number(row.seq), message: "رقم الفاتورة محجوز لجهاز تاني" });
        continue;
      }
      if (!seen.has(row.entity_id)) seen.set(row.entity_id, Number(row.seq));
      applied.push(Number(row.seq));
    }
    return send(200, { applied, errors });
  }
  return send(404, { error: "not found" });
});
await new Promise((r) => server.listen(port, "127.0.0.1", r));
delete process.env.BARTIKA_DB_PORT;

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
fs.writeFileSync(configPath, JSON.stringify({ url: `http://127.0.0.1:${port}`, device: "proto" }));
await ensureDeviceToken({ configPath, dataDir: deviceDir, log: () => {} });
const sync = startSync({ db, configPath, dataDir: deviceDir, log: () => {} });
await sync.tick();
const block = await db.query("select from_no, to_no, next_no from public.invoice_number_blocks");

const sold = [];
for (let i = 0; i < 3; i++) {
  const r = await db.query("select public.create_sale($1,$2::jsonb,$3::jsonb,0,null,null,null,null) as s", [
    randomUUID(), JSON.stringify([{ variant_id: VID, quantity: 1 }]), JSON.stringify([{ method: "cash", amount: 500 }]),
  ]);
  sold.push({ invoice: Number(r.rows[0].s.invoice_number), id: r.rows[0].s.id });
}
const outboxOrder = (await db.query("select seq, entity_id from public.device_outbox where entity='sales' order by seq")).rows.map((r) => r.entity_id);

await sync.tick();
const totalRows = (await db.query("select count(*)::int n from public.device_outbox")).rows[0].n;
const totalDistinct = (await db.query("select count(distinct entity_id)::int n from public.device_outbox")).rows[0].n;
const afterFirst = await db.query("select count(*)::int n from public.device_outbox where synced_at is null");

const pushesBeforeIdle = requests.length;
await sync.tick();
const pushesAfterIdle = requests.length;

await db.query("update public.device_outbox set synced_at = null");
const beforeReplay = requests.length;
await sync.tick();
const replayPush = requests[requests.length - 1];
const uniqueSeen = seen.size;

const r4 = await db.query("select public.create_sale($1,$2::jsonb,$3::jsonb,0,null,null,null,null) as s", [
  randomUUID(), JSON.stringify([{ variant_id: VID, quantity: 1 }]), JSON.stringify([{ method: "cash", amount: 500 }]),
]);
rejectEntity = r4.rows[0].s.id;
await sync.tick();
const rejected = await db.query("select attempts, last_error, synced_at from public.device_outbox where entity_id=$1", [rejectEntity]);
const stateRow = await db.query("select online, last_error from public.device_sync_state where id=1");

console.log(JSON.stringify({
  label: "protocol test against an in-memory mock, not a real cloud",
  blocks_reserved: block.rows,
  sold_invoices: sold.map((s) => s.invoice),
  outbox_order_matches_sales: JSON.stringify(outboxOrder) === JSON.stringify(sold.map((s) => s.id)),
  outbox_rows_total: totalRows,
  outbox_distinct_entities: totalDistinct,
  push_requests_before_idle: requests.slice(0, pushesBeforeIdle).length,
  push_seqs_all: requests.slice(0, pushesBeforeIdle).flatMap((r) => r.seqs),
  every_request_ascending: requests.slice(0, pushesBeforeIdle).every((r) => r.seqs.every((v, i) => i === 0 || v > r.seqs[i - 1])),
  no_seq_sent_twice: (() => { const all = requests.slice(0, pushesBeforeIdle).flatMap((r) => r.seqs); return new Set(all).size === all.length; })(),
  unsynced_after_first_push: afterFirst.rows[0].n,
  requests_total: requests.length,
  pushes_after_idle_tick: pushesAfterIdle,
  replay_push_requests: requests.length - beforeReplay,
  replay_push_entities: replayPush ? replayPush.entities.length : 0,
  unique_entities_mock_holds: uniqueSeen,
  rejected_row: rejected.rows[0],
  sync_state: stateRow.rows[0],
}, null, 1));
server.close();
process.exit(0);
