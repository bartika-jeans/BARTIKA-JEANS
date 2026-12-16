// Outbox -> cloud sync. Runs inside the Electron main process next to the local
// database. It never blocks the till: every write is already committed locally and
// queued in public.device_outbox, and this worker only moves queued rows to the
// cloud when a connection appears.
//
// Exactly-once: each queued row carries the row's own uuid, and the cloud endpoint
// inserts with resolution=ignore-duplicates, so replaying a batch can never create a
// second invoice, a second payment or a second sale line.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

const INTERVAL_MS = 15000;
const BATCH = 50;
const KEEP_SYNCED_DAYS = 7;

// The installer ships the cloud address only. The token belongs to this install and is
// issued on first run, then kept on the machine - never inside the downloadable file.
export function readCloudConfig(configPath, tokenPath) {
  try {
    if (!configPath || !fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
    if (!raw || !raw.url) return null;
    let token = raw.token ? String(raw.token) : "";
    if (!token && tokenPath) {
      try {
        if (fs.existsSync(tokenPath)) {
          const saved = JSON.parse(fs.readFileSync(tokenPath, "utf8"));
          if (saved && saved.token) token = String(saved.token);
        }
      } catch {
        /* a damaged token file just means registering again */
      }
    }
    const enrollmentCode = raw.enrollmentCode ? String(raw.enrollmentCode) : "";
    return { url: String(raw.url).replace(/\/+$/, ""), token, device: raw.device || "bartika-laptop", enrollmentCode };
  } catch {
    return null;
  }
}

function installId(dataDir) {
  const file = path.join(dataDir, "install-id.txt");
  try {
    if (fs.existsSync(file)) {
      const saved = fs.readFileSync(file, "utf8").trim();
      if (saved) return saved;
    }
  } catch {
    /* fall through and make one */
  }
  const fresh = randomUUID();
  try {
    fs.writeFileSync(file, fresh, { mode: 0o600 });
  } catch {
    /* the id only has to survive a restart, and the token file is the real state */
  }
  return fresh;
}

/** Registers this install with the cloud and keeps the token it answers with. */
export async function registerInstall({ config, dataDir, log = () => {} }) {
  const tokenPath = path.join(dataDir, "cloud-token.json");
  try {
    const res = await fetch(`${config.url}/api/device/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        install_id: installId(dataDir),
        device_name: config.device,
        // The code the shop hands a new till once. An install the shop already enrolled rotates
        // its token without it, so this is only needed the first time this machine registers.
        enrollment_code: config.enrollmentCode || process.env.BARTIKA_ENROLLMENT_CODE || "",
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      const said = await res.text().catch(() => "");
      log(`register failed: cloud answered ${res.status}: ${said.slice(0, 200)}`);
      return "";
    }
    const data = await res.json().catch(() => null);
    if (!data || !data.token) {
      log("register failed: no token in the answer");
      return "";
    }
    fs.writeFileSync(
      tokenPath,
      JSON.stringify({ token: String(data.token), device: config.device, registered_at: new Date().toISOString() }),
      { mode: 0o600 },
    );
    log("registered this install with the cloud");
    return String(data.token);
  } catch (e) {
    log(`register offline: ${e && e.message ? e.message : e}`);
    return "";
  }
}

/** Returns {url, token} for this machine, registering it once if it has no token yet. */
export async function ensureDeviceToken({ configPath, dataDir, log = () => {} }) {
  const tokenPath = path.join(dataDir, "cloud-token.json");
  const config = readCloudConfig(configPath, tokenPath);
  if (!config) return null;
  if (config.token) return config;
  const token = await registerInstall({ config, dataDir, log });
  return { ...config, token };
}

export function startSync({ db, configPath, dataDir, log = () => {} }) {
  let config = null;
  let enrollmentWaitLogged = false;
  let stopped = false;
  let running = false;

  async function state(patch) {
    const keys = Object.keys(patch);
    if (!keys.length) return;
    const sets = keys.map((k, i) => `${k} = $${i + 1}`).join(", ");
    try {
      await db.query(`update public.device_sync_state set ${sets} where id = 1`, keys.map((k) => patch[k]));
    } catch (e) {
      log(`sync state write failed: ${e && e.message ? e.message : e}`);
    }
  }

  async function pendingCount() {
    try {
      const r = await db.query("select count(*)::int as c from public.device_outbox where synced_at is null");
      return r.rows[0] ? r.rows[0].c : 0;
    } catch {
      return 0;
    }
  }

  async function pushOnce() {
    const { rows } = await db.query(
      "select seq, entity, entity_id, op, payload from public.device_outbox where synced_at is null order by seq limit $1",
      [BATCH],
    );
    if (!rows.length) {
      await state({ online: true, last_ok_at: new Date().toISOString(), last_error: null });
      return { pushed: 0, pending: 0, online: true };
    }
    await state({ last_attempt_at: new Date().toISOString() });
    const sendBatch = () => fetch(`${config.url}/api/device/sync`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-device-token": config.token },
      body: JSON.stringify({
        device: config.device,
        batch: rows.map((r) => ({
          seq: Number(r.seq), entity: r.entity, entity_id: r.entity_id, op: r.op, payload: r.payload,
        })),
      }),
      signal: AbortSignal.timeout(25000),
    });
    let res;
    try {
      res = await sendBatch();
      if (res.status === 401) {
        const reason = await res.clone().json().catch(() => null);
        if (reason && reason.error === "unauthorized") {
          log("sync token rejected by cloud; rotating the registration token");
          const freshToken = await registerInstall({ config, dataDir, log });
          if (freshToken) {
            config = { ...config, token: freshToken };
            res = await sendBatch();
          }
        }
      }
    } catch (e) {
      const message = e && e.message ? e.message : String(e);
      await state({ online: false, last_error: `no connection: ${message}` });
      log(`sync offline: ${message}`);
      return { pushed: 0, pending: await pendingCount(), online: false };
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      const message = `cloud answered ${res.status}: ${body.slice(0, 200)}`;
      await state({ online: res.status < 500, last_error: message });
      log(`sync failed: ${message}`);
      return { pushed: 0, pending: await pendingCount(), online: res.status < 500 };
    }
    const data = await res.json().catch(() => ({ applied: [], errors: [] }));
    const applied = Array.isArray(data.applied) ? data.applied : [];
    const errors = Array.isArray(data.errors) ? data.errors : [];
    if (applied.length) {
      await db.query(
        "update public.device_outbox set synced_at = now(), last_error = null where seq = any($1::bigint[])",
        [applied],
      );
    }
    for (const err of errors) {
      await db.query(
        "update public.device_outbox set attempts = attempts + 1, last_error = $2 where seq = $1",
        [err.seq, String(err.message || "unknown error").slice(0, 500)],
      ).catch(() => {});
    }
    await state({
      online: true,
      last_ok_at: applied.length ? new Date().toISOString() : undefined,
      last_error: errors.length ? `${errors.length} rows rejected: ${errors[0].message}` : null,
    });
    log(`sync: applied ${applied.length}, rejected ${errors.length}, queued ${rows.length}`);
    return { pushed: applied.length, pending: await pendingCount(), online: true };
  }

  // The block of invoice numbers this till prints comes from the cloud, so every till in the
  // shop draws from one sequence. Top up while there is still runway; the till never waits.
  // A bigger block means fewer round trips and enough runway to warn before it empties; the
  // top-up fires at a quarter of it, and the till shows the same warning on screen.
  const INVOICE_BLOCK_SIZE = 100;
  const INVOICE_TOP_UP_AT = 25;

  async function ensureInvoiceBlock() {
    try {
      const r = await db.query(
        "select from_no, to_no, next_no from public.invoice_number_blocks where next_no <= to_no order by created_at desc, id desc limit 1",
      );
      const row = r.rows[0];
      const left = row ? Number(row.to_no) - Number(row.next_no) + 1 : 0;
      // Top up while the till still has runway: the cashier must never reach the last number
      // without a warning, and a block of 100 numbers is reserved well before this fires.
      if (left > INVOICE_TOP_UP_AT) return;
      log(`invoice numbers low (${left} left): asking the cloud for the next block`);
      const code = installId(dataDir).replace(/-/g, "").slice(0, 20);
      const reserve = () => fetch(`${config.url}/api/device/invoice-block`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-device-token": config.token },
        body: JSON.stringify({ device_code: code, size: INVOICE_BLOCK_SIZE }),
        signal: AbortSignal.timeout(20000),
      });
      let res = await reserve();
      if (res.status === 401) {
        // The token this machine stored no longer matches a live registration. The machine is
        // signed in, so it registers itself again and asks once more instead of leaving the
        // shop with no numbers to sell.
        log("invoice block not reserved: cloud answered 401; registering this install again");
        const fresh = await registerInstall({ config, dataDir, log });
        if (fresh) {
          config = { ...config, token: fresh };
          res = await reserve();
        }
      }
      if (!res.ok) {
        log(`invoice block not reserved: cloud answered ${res.status}`);
        return;
      }
      const block = await res.json().catch(() => null);
      if (!block || !Number(block.to_no)) return;
      await db.query(
        "insert into public.invoice_number_blocks(device_code, from_no, to_no, next_no) values ($1,$2,$3,$4)",
        [String(block.device_code || code).slice(0, 20), Number(block.from_no), Number(block.to_no), Number(block.next_no)],
      );
      log(`invoice block reserved: ${block.from_no}-${block.to_no}`);
    } catch (e) {
      log(`invoice block reservation failed: ${e && e.message ? e.message : e}`);
    }
  }

  // After a successful push, tell the cloud how far this till actually got, so the next
  // reservation starts near the frontier instead of leaving the rest of the block stranded.
  async function handBackBlock() {
    try {
      const r = await db.query(
        "select from_no, to_no, next_no from public.invoice_number_blocks where next_no <= to_no order by created_at desc, id desc limit 1",
      );
      const row = r.rows[0];
      if (!row) return;
      const left = Number(row.to_no) - Number(row.next_no) + 1;
      if (left <= 0) return;
      const code = installId(dataDir).replace(/-/g, "").slice(0, 20);
      const res = await fetch(`${config.url}/api/device/invoice-block/release`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-device-token": config.token },
        body: JSON.stringify({ device_code: code, next_no: Number(row.next_no) }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) return;
      const said = await res.json().catch(() => null);
      if (said && Number(said.released) > 0) {
        await db.query("update public.invoice_number_blocks set to_no = $1 where next_no = $2", [Number(row.next_no) - 1, Number(row.next_no)]);
        log(`invoice block handed back: ${said.released} unused numbers`);
      }
    } catch (e) {
      log(`invoice block hand-back failed: ${e && e.message ? e.message : e}`);
    }
  }

  async function tick() {
    if (stopped || running) return;
    running = true;
    try {
      // Re-read while unpaired: enrollment may complete while this worker is already running.
      // Once a token appears on disk, the next tick must pick it up without restarting the app.
      if (!config || !config.token) {
        const refreshed = readCloudConfig(configPath, path.join(dataDir || ".", "cloud-token.json"));
        if (!refreshed || !refreshed.token) {
          if (refreshed && !enrollmentWaitLogged) log("sync waiting for device enrollment");
          enrollmentWaitLogged = Boolean(refreshed);
          config = null;
          return;
        }
        config = refreshed;
        enrollmentWaitLogged = false;
        log("sync picked up the registered device token");
      }
      await ensureInvoiceBlock();
      await pushOnce();
      await db.query(
        "delete from public.device_outbox where synced_at is not null and synced_at < now() - ($1 || ' days')::interval",
        [String(KEEP_SYNCED_DAYS)],
      ).catch(() => {});
    } catch (e) {
      log(`sync tick error: ${e && e.message ? e.message : e}`);
    } finally {
      running = false;
    }
  }

  const shipped = readCloudConfig(configPath, path.join(dataDir || ".", "cloud-token.json"));
  if (!shipped) {
    log("sync disabled: no cloud-sync.json next to the seed");
    return { stop() {}, tick, pendingCount };
  }
  log(`sync enabled: ${shipped.url}`);
  const timer = setInterval(tick, INTERVAL_MS);
  if (timer.unref) timer.unref();
  setTimeout(tick, 4000).unref?.();
  return {
    stop() { stopped = true; clearInterval(timer); },
    tick,
    pendingCount,
  };
}
