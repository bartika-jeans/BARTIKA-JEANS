/* eslint-disable @typescript-eslint/no-require-imports -- Electron main process is a CommonJS entry point. */
"use strict";

/**
 * The shop's own settings, kept beside the app's user data so the app can be pointed at a new
 * address without building a new installer.
 *
 * Two rules shape this file:
 *  - the site address is plain text, because it is not a secret and it must be readable when
 *    something goes wrong;
 *  - the sync token is a secret, so it is only ever written after Electron's safeStorage encrypted
 *    it (DPAPI on Windows). When encryption is unavailable the save is refused instead of falling
 *    back to plain text, because a token sitting in a readable file is worse than no token.
 */

const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_ORIGIN = "https://bartika-jeans.vercel.app";
const SETTINGS_FILE = "settings.json";
const ENV_APP_URL = "BARTIKA_APP_URL";
const ENV_SYNC_TOKEN = "BARTIKA_SYNC_TOKEN";

/** A shop address must be https, must have a real host, and must not carry a login. */
function normaliseOrigin(value) {
  const text = String(value === undefined || value === null ? "" : value).trim();
  if (!text) return null;
  let url;
  try {
    url = new URL(text);
  } catch (_error) {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (!url.hostname || url.hostname.indexOf(".") === -1) return null;
  return url.origin;
}

function dashboardUrl(origin) {
  return origin.replace(/\/+$/, "") + "/dashboard";
}

/** Show a token on screen without showing the token: last four characters only. */
function maskToken(value) {
  const text = String(value === undefined || value === null ? "" : value);
  if (!text) return "";
  if (text.length <= 4) return "••••";
  return "••••" + text.slice(-4);
}

function settingsPath(dir) {
  return path.join(dir, SETTINGS_FILE);
}

function readRaw(dir) {
  try {
    const text = fs.readFileSync(settingsPath(dir), "utf8");
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_error) {
    return {};
  }
}

/**
 * Resolve the address the app opens, in order: what the shop saved, then the environment (a
 * technician's override), then the address compiled into the build.
 */
function resolve({ stored, env, fallback }) {
  const saved = normaliseOrigin(stored);
  if (saved) return { origin: saved, source: "saved" };
  const fromEnv = normaliseOrigin(env);
  if (fromEnv) return { origin: fromEnv, source: "env" };
  const built = normaliseOrigin(fallback);
  return { origin: built || DEFAULT_ORIGIN, source: built ? "built-in" : "default" };
}

/**
 * @param {string} dir userData directory
 * @param {{encrypt?: (text: string) => string|null, decrypt?: (blob: string) => string|null, env?: Record<string,string>}} deps
 */
function load(dir, deps) {
  const options = deps || {};
  const raw = readRaw(dir);
  const env = options.env || {};
  const resolved = resolve({ stored: raw.appUrl, env: env[ENV_APP_URL], fallback: DEFAULT_ORIGIN });

  let syncToken = "";
  let tokenState = "empty";
  const storedToken = raw.syncToken;
  if (storedToken && typeof storedToken === "object" && storedToken.encrypted && storedToken.value) {
    let plain = null;
    try {
      plain = options.decrypt ? options.decrypt(String(storedToken.value)) : null;
    } catch (_error) {
      plain = null;
    }
    if (plain) {
      syncToken = plain;
      tokenState = "saved";
    } else {
      tokenState = "unreadable";
    }
  } else if (storedToken && typeof storedToken === "object" && storedToken.value) {
    // A plain-text token from an older build: read it, and rewrite it encrypted on the next save.
    syncToken = String(storedToken.value);
    tokenState = "plain";
  }
  if (!syncToken && env[ENV_SYNC_TOKEN]) {
    syncToken = String(env[ENV_SYNC_TOKEN]);
    tokenState = "env";
  }

  return { origin: resolved.origin, originSource: resolved.source, syncToken, tokenState };
}

/**
 * Save the shop's settings. An empty token clears it. A non-empty token is only stored when the
 * caller can encrypt it; otherwise the save fails with a message the screen shows as-is.
 */
function save(dir, values, deps) {
  const options = deps || {};
  const origin = normaliseOrigin(values && values.appUrl);
  if (!origin) return { ok: false, error: "عنوان الموقع غير صالح: لازم يبدأ بـ https ويكون فيه اسم نطاق." };

  const token = String((values && values.syncToken) || "").trim();
  const next = { version: 1, appUrl: origin };

  if (token) {
    let blob = null;
    try {
      blob = options.encrypt ? options.encrypt(token) : null;
    } catch (_error) {
      blob = null;
    }
    if (!blob) {
      return { ok: false, error: "الجهاز مش قادر يشفر الرمز، فمش هيتحفظ في ملف مقروء. اتأكد إن الجهاز بيدعم التشفير وجرب تاني." };
    }
    next.syncToken = { encrypted: true, value: blob };
  }

  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(settingsPath(dir), JSON.stringify(next, null, 2), "utf8");
    return { ok: true, origin };
  } catch (error) {
    return { ok: false, error: "تعذر حفظ الإعدادات: " + (error && error.message ? error.message : String(error)) };
  }
}

module.exports = {
  DEFAULT_ORIGIN,
  ENV_APP_URL,
  ENV_SYNC_TOKEN,
  SETTINGS_FILE,
  dashboardUrl,
  load,
  maskToken,
  normaliseOrigin,
  resolve,
  save,
  settingsPath
};
