// Outbox -> cloud sync. Runs inside the Electron main process next to the local
// database. It never blocks the till: every write is already committed locally and
// queued in public.device_outbox, and this worker only moves queued rows to the
// cloud when a connection appears.
//
// Exactly-once: each queued row carries the row's own uuid, and the cloud endpoint
// inserts with resolution=ignore-duplicates, so replaying a batch can never create a
// second invoice, a second payment or a second sale line.
import fs from "node:fs";

const INTERVAL_MS = 15000;
const BATCH = 50;
const KEEP_SYNCED_DAYS = 7;

export function readCloudConfig(configPath) {
  try {
    if (!configPath || !fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
    if (!raw || !raw.url || !raw.token) return null;
    return { url: String(raw.url).replace(/\/+$/, ""), token: String(raw.token), device: raw.device || "bartika-laptop" };
  } catch {
    return null;
  }
}

export function startSync({ db, configPath, log = () => {} }) {
  const config = readCloudConfig(configPath);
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
    let res;
    try {
      res = await fetch(`${config.url}/api/device/sync`, {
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

  async function tick() {
    if (stopped || running) return;
    running = true;
    try {
      if (!config) return;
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

  if (!config) {
    log("sync disabled: no cloud-sync.json next to the seed");
    return { stop() {}, tick, pendingCount };
  }
  log(`sync enabled: ${config.url}`);
  const timer = setInterval(tick, INTERVAL_MS);
  if (timer.unref) timer.unref();
  setTimeout(tick, 4000).unref?.();
  return {
    stop() { stopped = true; clearInterval(timer); },
    tick,
    pendingCount,
  };
}
