// First-run bootstrap for a public build: the installer carries no shop data, so a
// fresh laptop asks the cloud for the shop snapshot once and loads it locally. After
// that the app is offline-first exactly like the private build: local database first,
// queue, sync.
import path from "node:path";
import { ensureDeviceToken, readCloudConfig } from "./sync.mjs";

export async function bootstrapFromCloud({ db, configPath, dataDir, log = () => {} }) {
  const tokenPath = path.join(dataDir, "cloud-token.json");
  const savedConfig = readCloudConfig(configPath, tokenPath);
  if (!savedConfig) return { loaded: false, reason: "no cloud config" };
  // A first-run device must be enrolled by the shop owner before it can receive a token.
  // Do not spam the cloud with empty registration attempts while the login screen is waiting.
  if (!savedConfig.token && !savedConfig.enrollmentCode) {
    return { loaded: false, reason: "device enrollment required" };
  }
  const config = savedConfig.token
    ? savedConfig
    : await ensureDeviceToken({ configPath, dataDir, log });
  if (!config || !config.token) return { loaded: false, reason: "device enrollment required" };

  const { isEmptyDatabase, loadData } = await import("./seed.mjs");
  if (!(await isEmptyDatabase(db))) return { loaded: false, reason: "already has data" };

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

  const out = await loadData(db, data, dataDir);
  log(`bootstrap loaded: ${JSON.stringify(out.loaded || {})}`);
  return { loaded: true, ...out };
}

/** Keeps trying in the background: a first run without internet still fills itself later. */
export function startBootstrapRetry({ db, configPath, dataDir, log = () => {}, everyMs = 60000, attempts = 60 }) {
  let done = false;
  let left = attempts;
  const timer = setInterval(async () => {
    if (done || left-- <= 0) {
      clearInterval(timer);
      return;
    }
    try {
      const result = await bootstrapFromCloud({ db, configPath, dataDir, log });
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
