// A stand-in for the shop's server, for the offline acceptance test only.
//
// It runs the real migrations on a real database and exposes the four endpoints the counter
// app talks to: register, reserve a block, hand back a block, and push the outbox. It is not
// the production server; it exists so a device can be driven online once and then offline with
// nothing mocked in the device itself.
//
// usage: node scripts/offline-test/cloud-stub.mjs <dataDir> <port>
import http from "node:http";
import fs from "node:fs";
import { randomUUID, randomBytes } from "node:crypto";

const P = process.env.DEVICE_PAYLOAD || "/tmp/x202/resources/app.asar.unpacked";
export async function startStub({ dataDir, port }) {
fs.mkdirSync(dataDir, { recursive: true });
const { startDb } = await import(`${P}/device/db.mjs`);
const { db } = await startDb(dataDir, "/tmp/bjm/supabase/migrations", "/tmp/bjm/device/migrations");

const tokens = new Map();
const seen = new Set();

const json = (res, code, body) => {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const token = req.headers["x-device-token"] || "";
  let body = "";
  for await (const chunk of req) body += chunk;
  const payload = body ? JSON.parse(body) : {};

  if (url.pathname === "/healthz") return json(res, 200, { ok: true });

  if (url.pathname === "/api/device/register" && req.method === "POST") {
    const installId = String(payload.install_id || "");
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(installId)) return json(res, 400, { error: "install_id required" });
    const fresh = `stub_${randomBytes(16).toString("base64url")}`;
    tokens.set(fresh, installId);
    await db.query(
      "insert into public.device_registrations(install_id, device_name, token_hash, revoked) values($1,$2,$3,false) on conflict (install_id) do update set token_hash=excluded.token_hash, revoked=false",
      [installId, String(payload.device_name || "stub-device"), fresh],
    ).catch(() => {});
    return json(res, 200, { ok: true, token: fresh });
  }

  if (url.pathname === "/api/device/invoice-block" && req.method === "POST") {
    if (!tokens.has(token)) return json(res, 401, { error: "unauthorized" });
    const r = await db.query("select public.reserve_invoice_block_for_device($1,$2) as b", [
      String(payload.device_code || "stub"),
      Number(payload.size || 20),
    ]);
    return json(res, 200, r.rows[0].b);
  }

  if (url.pathname === "/api/device/invoice-block/release" && req.method === "POST") {
    if (!tokens.has(token)) return json(res, 401, { error: "unauthorized" });
    const r = await db.query("select public.release_invoice_block_for_device($1,$2) as b", [
      String(payload.device_code || "stub"),
      payload.next_no == null ? null : Number(payload.next_no),
    ]);
    return json(res, 200, r.rows[0].b);
  }

  if (url.pathname === "/api/device/sync" && req.method === "POST") {
    if (!tokens.has(token)) return json(res, 401, { error: "unauthorized" });
    const rows = Array.isArray(payload.rows) ? payload.rows : [];
    let applied = 0;
    for (const row of rows) {
      const key = `${row.table}:${row.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      applied += 1;
    }
    return json(res, 200, { ok: true, applied, received: rows.length });
  }

  return json(res, 404, { error: "not found" });
});

await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
console.log(`cloud stub on 127.0.0.1:${port}, data ${dataDir}`);
return { server, db, tokens };
}

if (process.argv[1] && process.argv[1].endsWith("cloud-stub.mjs")) {
  const port = Number(process.argv[3] || 4100);
  await startStub({ dataDir: process.argv[2] || "/tmp/h/cloud-stub", port });
}
