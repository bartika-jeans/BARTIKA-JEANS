// First-run bootstrap for a public build: the installer carries no shop data, so a
// fresh laptop asks the cloud for the shop snapshot once and loads it locally. After
// that the app is offline-first exactly like the private build: local database first,
// queue, sync.
import path from "node:path";
import { readCloudConfig } from "./sync.mjs";

let bootstrapInFlight = null;

export function bootstrapFromCloud(options) {
  // The retry timer and the first-run enrollment screen can fire together. Share one
  // bootstrap operation so the same snapshot is never inserted twice into the local DB.
  if (bootstrapInFlight) return bootstrapInFlight;
  bootstrapInFlight = runBootstrapFromCloud(options).finally(() => {
    bootstrapInFlight = null;
  });
  return bootstrapInFlight;
}

async function syncCloudAccounts(db, data, log = () => {}) {
  const users = Array.isArray(data.auth_users) ? data.auth_users : [];
  const profiles = Array.isArray(data.profiles) ? data.profiles : [];
  if (!users.length) throw new Error("cloud snapshot contains no Auth users");

  const profilesById = new Map(profiles.filter((profile) => profile && profile.id).map((profile) => [profile.id, profile]));
  let synced = 0;

  for (const user of users) {
    if (!user?.id || !user?.email) continue;
    // Preserve any existing local user ID so local invoices and seller references remain valid.
    const existing = await db.query(
      "select id from auth.users where lower(email)=lower($1) order by created_at asc limit 1",
      [user.email],
    );
    const localId = existing.rows[0]?.id || user.id;
    await db.query(
      "insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values ($1,$2,'cloud-login-required','{}'::jsonb) on conflict (id) do update set email=excluded.email",
      [localId, user.email],
    );

    const profile = profilesById.get(user.id);
    if (profile) {
      await db.query(
        `insert into public.profiles (id, full_name, role, is_active, max_discount_percent, created_at)
         values ($1,$2,$3::public.app_role,$4,$5,coalesce($6::timestamptz, now()))
         on conflict (id) do update set
           full_name=excluded.full_name,
           role=excluded.role,
           is_active=excluded.is_active,
           max_discount_percent=excluded.max_discount_percent`,
        [
          localId,
          profile.full_name || "",
          profile.role || "seller",
          profile.is_active === true,
          Number(profile.max_discount_percent || 0),
          profile.created_at || null,
        ],
      );
    }
    synced++;
  }

  if (!synced) throw new Error("cloud snapshot contains no usable Auth users");
  log(`cloud account bootstrap: synchronized ${synced} account(s); local shop data was preserved`);
  return synced;
}

async function runBootstrapFromCloud({ db, configPath, dataDir, log = () => {} }) {
  const tokenPath = path.join(dataDir, "cloud-token.json");
  const savedConfig = readCloudConfig(configPath, tokenPath);
  if (!savedConfig) return { loaded: false, reason: "no cloud config" };
  // Registration is an explicit action on the login screen. Bootstrap must never register
  // devices itself: it only consumes the token that the enrollment route saved on this PC.
  if (!savedConfig.token) return { loaded: false, reason: "device enrollment required" };
  const config = savedConfig;

  const { isEmptyDatabase, loadData } = await import("./seed.mjs");
  const emptyDatabase = await isEmptyDatabase(db);

  let res;
  try {
    res = await fetch(`${config.url}/api/device/bootstrap`, {
      headers: { "x-device-token": config.token },
      signal: AbortSignal.timeout(25000),
    });
  } catch (e) {
    return { loaded: false, reason: `no connection: ${e && e.message ? e.message : e}` };
  }
  if (!res.ok) return { loaded: false, reason: `cloud answered ${res.status}` };

  let data;
  try {
    data = await res.json();
  } catch {
    return { loaded: false, reason: "cloud sent no json" };
  }
  if (!data || !Array.isArray(data.products) || !data.products.length) {
    return { loaded: false, reason: "cloud returned no catalog" };
  }

  if (emptyDatabase) {
    const out = await loadData(db, data, dataDir);
    log(`bootstrap loaded: ${JSON.stringify(out.loaded || {})}`);
    return { loaded: true, mode: "full_snapshot", ...out };
  }

  // Existing local sales, invoices, products and stock must never be overwritten by a
  // bootstrap retry. Only bring the cloud's Auth users and matching roles into the local DB.
  const accountsSynced = await syncCloudAccounts(db, data, log);
  return {
    loaded: false,
    mode: "accounts_only",
    accountsSynced,
    reason: "local shop data preserved; cloud login accounts synchronized",
  };
}

/** Keeps trying in the background: a first run without internet still fills itself later. */
export function startBootstrapRetry({ db, configPath, dataDir, log = () => {}, onLoaded = async () => {}, everyMs = 60000, attempts = 60 }) {
  let done = false;
  let left = attempts;
  const timer = setInterval(async () => {
    if (done || left-- <= 0) {
      clearInterval(timer);
      return;
    }
    try {
      const result = await bootstrapFromCloud({ db, configPath, dataDir, log });
      if (result.loaded || result.mode === "accounts_only") {
        try {
          await onLoaded(result);
        } catch (e) {
          log(`post-bootstrap cleanup failed: ${e && e.message ? e.message : e}`);
        }
      }
      if (result.loaded) {
        done = true;
        clearInterval(timer);
        log("bootstrap finished after retry");
      } else if (
        result.reason &&
        !result.reason.startsWith("no connection") &&
        result.reason !== "not registered yet" &&
        result.reason !== "device enrollment required"
      ) {
        done = true;
        clearInterval(timer);
        log(`bootstrap stopped: ${result.reason}`);
      }
    } catch (e) {
      log(`bootstrap retry error: ${e && e.message ? e.message : e}`);
    }
  }, everyMs);
  if (timer.unref) timer.unref();
  return { stop() { clearInterval(timer); } };
}
