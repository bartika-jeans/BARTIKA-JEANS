/* eslint-disable @typescript-eslint/no-require-imports -- Electron main process is a CommonJS entry point. */
"use strict";

// Device product Electron shell: the whole shop runs inside this process.
//   PGlite (userData/shop-data) -> postgres socket 5433 -> PostgREST 3001
//   device server (auth, setup assets) -> 3002
//   Next.js (production server, same process) -> 3100
// The window only ever loads http://127.0.0.1:3100 - fully offline.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { app, BrowserWindow, dialog, shell } = require("electron");
const { pathToFileURL } = require("node:url");

// Windows hands us paths like D:\\BartikaJeans\\... and ESM import() only accepts
// file:, data:, node: and electron: URLs - a bare Windows path throws
// "Received protocol 'd:'". Every module below is loaded through this.
function importFile(filePath) {
  return import(pathToFileURL(filePath).href);
}

const NEXT_PORT = 3100;
const APP_ORIGIN = `http://127.0.0.1:${NEXT_PORT}`;

let mainWindow = null;
let logFilePath = null;
let postgrestChild = null;
let dbHandle = null;
let firstRunDataDir = null; // set when this run starts the shop database from nothing
let quitting = false;

function writeLog(message) {
  const line = `[${new Date().toISOString()}] ${message}\r\n`;
  try {
    if (logFilePath) fs.appendFileSync(logFilePath, line, "utf8");
    else process.stderr.write(line);
  } catch (_e) {
    process.stderr.write(line);
  }
}

function resolveLogPath() {
  try {
    const dir = path.join(app.getPath("userData"), "logs");
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, "startup.log");
  } catch (_e) {
    return null;
  }
}

let fatalReported = false;
// A native binary that cannot load one of its DLLs exits with a Windows NTSTATUS code.
// A bare number told nobody anything, so translate the ones that actually happen.
function explainExitCode(code) {
  const hex = code === null || code === undefined ? "غير معروف" : "0x" + (code >>> 0).toString(16).toUpperCase();
  const known = {
    "0x1": "قاعدة البيانات خرجت بخطأ، وغالبًا المنفذ 3001 مشغول أو الإعداد غير صالح.",
    "0x2": "ملف الإعداد غير صالح.",
    "0xC0000135": "البرنامج مش لاقي مكتبة مطلوبة (DLL ناقصة).",
    "0xC000007B": "فيه تعارض في نسخة مكتبة (32/64 بت أو إصدار مختلف).",
    "0xC0000142": "مكتبة موجودة بس فشلت في التحميل.",
    "0x80070005": "صلاحيات غير كافية.",
  };
  return `${hex} — ${known[hex] || "خرج لسبب غير معروف."}`;
}

function reportFatal(title, message) {
  writeLog(`FATAL ${title}: ${message}`);
  if (fatalReported) return;
  fatalReported = true;
  dialog.showErrorBox(title, `${message}\n\nملف السجل: ${logFilePath || "startup.log"}`);
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// A run that was killed, or an older install, can leave postgrest holding port 3001;
// the next start then dies with "resource busy" and exit code 1. We hold the
// single-instance lock, so any postgrest still running belongs to a dead session.
async function clearStalePostgrest() {
  const { spawn } = require("node:child_process");
  const run = (cmd, args) => new Promise((r) => {
    try { const p = spawn(cmd, args, { stdio: "ignore" }); p.on("exit", r); p.on("error", r); } catch (_e) { r(); }
  });
  if (process.platform === "win32") await run("taskkill", ["/F", "/IM", "postgrest.exe"]);
  else await run("pkill", ["-f", "resources/bin/postgrest"]);
  for (let i = 0; i < 24; i++) {
    try { await fetch("http://127.0.0.1:3001/", { signal: AbortSignal.timeout(500) }); }
    catch (_e) { writeLog("port 3001 is free"); return; }
    await sleep(250);
  }
  writeLog("port 3001 is still answering after stopping stale postgrest processes");
}

function resourcesPath(...parts) {
  // Packaged: resources/app.asar.unpacked + resources/next-standalone. Dev: repo paths.
  return app.isPackaged
    ? path.join(process.resourcesPath, ...parts)
    : path.join(__dirname, "..", "..", ...parts);
}

function dirHasFiles(dir) {
  try {
    return fs.existsSync(dir) && fs.readdirSync(dir).length > 0;
  } catch {
    return false;
  }
}

function dataDirPointerPath() {
  return path.join(app.getPath("userData"), "shop-data-location.json");
}

function saveDataDirOverride(dataDir) {
  const pointer = dataDirPointerPath();
  fs.mkdirSync(path.dirname(pointer), { recursive: true });
  const temp = pointer + ".tmp";
  fs.writeFileSync(temp, JSON.stringify({ dataDir: path.resolve(dataDir) }, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(temp, pointer);
}

function readDataDirOverride() {
  try {
    const saved = JSON.parse(fs.readFileSync(dataDirPointerPath(), "utf8"));
    if (!saved || typeof saved.dataDir !== "string" || !saved.dataDir.trim()) return "";
    const candidate = path.resolve(saved.dataDir);
    if (path.isAbsolute(candidate) && dirHasFiles(candidate)) return candidate;
  } catch (_e) { /* no persistent recovery directory selected */ }
  return "";
}

function pickDataDir() {
  const override = readDataDirOverride();
  if (override) return override;
  const preferred = path.join(app.getPath("userData"), "shop-data");
  if (dirHasFiles(preferred)) return preferred;
  const appData = app.getPath("appData");
  const legacy = [
    path.join(appData, "shop-device", "shop-data"),
    path.join(appData, "BARTIKA JEANS", "shop-data"),
    path.join(appData, "bartika-jeans", "shop-data"),
    path.join(appData, "bartika-jeans-device", "shop-data"),
  ];
  for (const candidate of legacy) {
    if (candidate !== preferred && dirHasFiles(candidate)) return candidate;
  }
  return preferred;
}


const CATALOG_ONLY_RESET_VERSION = "catalog-only-2026-12-17";

function catalogResetManifestPath() {
  return path.join(app.getPath("userData"), "catalog-only-reset.json");
}

function discoverLegacyShopDataDirs() {
  const appData = app.getPath("appData");
  const userData = app.getPath("userData");
  const roots = [
    readDataDirOverride(),
    path.join(userData, "shop-data"),
    path.join(appData, "shop-device", "shop-data"),
    path.join(appData, "BARTIKA JEANS", "shop-data"),
    path.join(appData, "bartika-jeans", "shop-data"),
    path.join(appData, "bartika-jeans-device", "shop-data"),
    // App-owned daily exports/backups created by earlier desktop releases.
    path.join(app.getPath("documents"), "BARTIKA-Backups"),
  ].filter(Boolean);
  const found = new Set();
  for (const candidate of roots) {
    const absolute = path.resolve(candidate);
    if (dirHasFiles(absolute)) found.add(absolute);
    try {
      const parent = path.dirname(absolute);
      const prefix = path.basename(absolute);
      for (const name of fs.readdirSync(parent)) {
        if (name.startsWith(`${prefix}.broken-`) || name.startsWith(`${prefix}.recovered-`)) {
          const sibling = path.join(parent, name);
          if (dirHasFiles(sibling)) found.add(path.resolve(sibling));
        }
      }
    } catch (_e) { /* absent legacy roots are expected */ }
  }
  return [...found];
}

function beginCatalogOnlyReset() {
  const manifestPath = catalogResetManifestPath();
  try {
    const saved = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (saved && saved.version === CATALOG_ONLY_RESET_VERSION &&
        typeof saved.dataDir === "string" && path.isAbsolute(saved.dataDir)) {
      const dataDir = path.resolve(saved.dataDir);
      fs.mkdirSync(dataDir, { recursive: true });
      saveDataDirOverride(dataDir);
      return { dataDir, active: saved.stage !== "complete" };
    }
  } catch (_e) { /* new install */ }

  const dataDir = path.join(app.getPath("userData"), "shop-data-products-only");
  if (dirHasFiles(dataDir)) {
    throw new Error("catalog-only data folder exists without a valid reset manifest; refusing to overwrite it");
  }
  const manifest = {
    version: CATALOG_ONLY_RESET_VERSION,
    stage: "awaiting-cloud-catalog",
    dataDir,
    legacyDataDirs: discoverLegacyShopDataDirs(),
    createdAt: new Date().toISOString(),
  };
  fs.mkdirSync(dataDir, { recursive: true });
  const temp = manifestPath + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(temp, manifestPath);
  saveDataDirOverride(dataDir);
  return { dataDir, active: true };
}

async function finalizeCatalogOnlyReset(db, dataDir, log = () => {}) {
  const manifestPath = catalogResetManifestPath();
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")); }
  catch { return false; }
  if (!manifest || manifest.version !== CATALOG_ONLY_RESET_VERSION ||
      manifest.stage === "complete" || path.resolve(manifest.dataDir || "") !== path.resolve(dataDir)) {
    return false;
  }
  const check = await db.query(`
    select
      (select count(*) from public.products)::int as products,
      (select count(*) from public.product_variants)::int as variants,
      (select count(*) from public.product_images)::int as images,
      (select count(*) from public.product_colours)::int as colours,
      (select count(*) from public.inventory)::int as inventory_rows,
      (select count(*) from public.inventory where quantity <> 0 or reserved_quantity <> 0)::int as nonzero_stock,
      (select count(*) from public.profiles where role = 'admin'::public.app_role and is_active = true)::int as active_admins
  `);
  const row = check.rows && check.rows[0];
  if (!row || Number(row.products) !== 6 || Number(row.variants) !== 42 ||
      Number(row.images) !== 8 || Number(row.colours) !== 8 ||
      Number(row.inventory_rows) !== 42 || Number(row.nonzero_stock) !== 0 ||
      Number(row.active_admins) < 1) {
    log("catalog reset: old local folders retained; complete catalog, media, zero stock and active admin were not verified");
    return false;
  }
  const active = path.resolve(dataDir);
  const protectedRoots = new Set([
    path.resolve(app.getPath("userData")),
    path.resolve(app.getPath("appData")),
    path.parse(active).root,
  ]);
  for (const oldDir of Array.isArray(manifest.legacyDataDirs) ? manifest.legacyDataDirs : []) {
    const candidate = path.resolve(String(oldDir || ""));
    if (!candidate || candidate === active || protectedRoots.has(candidate)) continue;
    if (!dirHasFiles(candidate)) continue;
    fs.rmSync(candidate, { recursive: true, force: true });
    log(`catalog reset: removed previous local shop data or generated backup folder ${candidate}`);
  }
  manifest.stage = "complete";
  manifest.completedAt = new Date().toISOString();
  const temp = manifestPath + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(temp, manifestPath);
  log("catalog-only reset complete: legacy local shop databases and generated backup folder removed; product catalog and images retained");
  return true;
}

// Facts about the machine and the data folder, written into the log so a failure that only
// happens on the shop's own PC can be read from the log instead of guessed at.
function machineFacts(dir) {
  const facts = {
    platform: process.platform,
    arch: process.arch,
    release: os.release(),
    totalMemMB: Math.round(os.totalmem() / 1048576),
    freeMemMB: Math.round(os.freemem() / 1048576),
    dir,
  };
  try {
    let files = 0;
    let bytes = 0;
    let stopped = false;
    const walk = (d) => {
      if (stopped) return;
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (files > 20000) { stopped = true; return; }
        const child = path.join(d, e.name);
        if (e.isDirectory()) walk(child);
        else {
          files += 1;
          try { bytes += fs.statSync(child).size; } catch (_e) { /* gone */ }
        }
      }
    };
    if (fs.existsSync(dir)) walk(dir);
    facts.files = files;
    facts.bytes = bytes;
    facts.walkStopped = stopped;
  } catch (e) {
    facts.walkError = e && e.message;
  }
  try {
    facts.pgVersion = fs.readFileSync(path.join(dir, "PG_VERSION"), "utf8").trim();
  } catch (_e) {
    facts.pgVersion = "missing";
  }
  return JSON.stringify(facts);
}

// A local database that will not open must never leave the shop without a till. A fresh
// database is proved to work first, the old folder is moved aside and kept, and only then
// does the fresh one become the live database. Nothing is ever deleted.
async function recoverDatabase(brokenDataDir, migrationsDir, deviceMigrationsDir, deviceDir) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const preserveIdentity = async (sourceDir, targetDir) => {
    try {
      const { preserveDeviceIdentity } = await importFile(path.join(deviceDir, "identity.mjs"));
      preserveDeviceIdentity(sourceDir, targetDir, writeLog);
    } catch (error) {
      writeLog(`recovery: identity preservation helper failed: ${error && error.message ? error.message : error}`);
    }
  };
  const asideDir = `${brokenDataDir}.broken-${stamp}`;
  let movedAside = false;
  let lastRenameError = null;

  // A previous PostgREST/PGlite child can keep the WASM database files locked on Windows.
  // Stop the stale child first, then retry transient Windows sharing violations.
  try { await clearStalePostgrest(); } catch (e) {
    writeLog(`recovery: stale PostgREST cleanup reported: ${e && e.message ? e.message : String(e)}`);
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      fs.renameSync(brokenDataDir, asideDir);
      movedAside = true;
      writeLog(`recovery: original database preserved at ${asideDir}`);
      break;
    } catch (e) {
      lastRenameError = e;
      if (!e || !["EPERM", "EBUSY", "EACCES"].includes(e.code)) break;
      if (attempt < 7) await sleep(350 * (attempt + 1));
    }
  }

  if (movedAside) {
    try {
      fs.mkdirSync(brokenDataDir, { recursive: true });
      // Keep the device's cloud identity with the recovered database. The original folder
      // remains intact in asideDir; only the three small identity/config files are copied.
      await preserveIdentity(asideDir, brokenDataDir);
      const fresh = await startDb(brokenDataDir, migrationsDir, deviceMigrationsDir);
      writeLog(`recovery: fresh database opened; the original remains at ${asideDir}`);
      dialog.showMessageBox({
        type: "warning",
        title: "تم تشغيل قاعدة بيانات جديدة",
        message: "قاعدة البيانات القديمة لم تفتح، وتم الاحتفاظ بنسختها كاملة.",
        detail: "النسخة القديمة محفوظة في:\n" + asideDir + "\n\nسيحاول البرنامج تنزيل بيانات المحل بعد تسجيل الجهاز. لا تحذف المجلد القديم؛ فقد يحتوي على فواتير لم تتم مزامنتها.",
        buttons: ["تمام"],
        noLink: true,
      }).catch(() => {});
      return { db: fresh.db, dataDir: brokenDataDir };
    } catch (e) {
      writeLog(`recovery: fresh database failed: ${e && e.message ? e.message : String(e)}`);
      try { fs.rmSync(brokenDataDir, { recursive: true, force: true }); } catch (_e) { /* remove only the new folder */ }
      try { fs.renameSync(asideDir, brokenDataDir); } catch (restoreError) {
        writeLog(`recovery: original data remains safe at ${asideDir}; restore failed: ${restoreError && restoreError.message}`);
      }
      return null;
    }
  }

  // If Windows still owns a handle, use a sibling database and persist its path for next launch.
  // Never delete, truncate, or rewrite the folder that failed to rename.
  const fallbackDir = `${brokenDataDir}.recovered-${stamp}`;
  try {
    // Windows may keep database files locked while still allowing these metadata files to
    // be copied. A stable install ID lets the cloud rotate a lost token without re-enrollment.
    await preserveIdentity(brokenDataDir, fallbackDir);
    const fresh = await startDb(fallbackDir, migrationsDir, deviceMigrationsDir);
    try {
      saveDataDirOverride(fallbackDir);
    } catch (pointerError) {
      try { if (fresh.socket && typeof fresh.socket.stop === "function") await fresh.socket.stop(); } catch (_e) { /* best effort */ }
      try { await fresh.db.close(); } catch (_e) { /* best effort */ }
      throw pointerError;
    }
    writeLog(`recovery: original folder left untouched at ${brokenDataDir}; using ${fallbackDir}; rename error: ${lastRenameError && lastRenameError.message}`);
    dialog.showMessageBox({
      type: "warning",
      title: "تم تشغيل قاعدة بيانات بديلة",
      message: "ملفات قاعدة البيانات القديمة كانت مقفولة، ففتحنا قاعدة جديدة من غير ما نلمسها.",
      detail: "البيانات القديمة محفوظة كما هي في:\n" + brokenDataDir + "\n\nالبرنامج يعمل الآن من:\n" + fallbackDir + "\n\nلا تحذف المجلد القديم؛ فقد يحتوي على فواتير لم تتم مزامنتها.",
      buttons: ["تمام"],
      noLink: true,
    }).catch(() => {});
    return { db: fresh.db, dataDir: fallbackDir };
  } catch (e) {
    try { fs.rmSync(fallbackDir, { recursive: true, force: true }); } catch (_e) { /* remove only the new fallback folder */ }
    writeLog(`recovery: alternate database failed: ${e && e.message ? e.message : String(e)}; original remains untouched at ${brokenDataDir}`);
    return null;
  }
}

async function startStack() {
  const deviceDir = app.isPackaged
    ? path.join(process.resourcesPath, "app.asar.unpacked", "device")
    : path.join(__dirname, "..");
  const migrationsDir = app.isPackaged
    ? path.join(process.resourcesPath, "app.asar.unpacked", "supabase", "migrations")
    : path.join(__dirname, "..", "..", "supabase", "migrations");
  // His old install kept its shop in its own app-data folder. If that folder is there and
  // this one is empty, use the old folder instead of starting a second, empty shop.
  // Catalogue-only release: initialise an isolated empty DB; never adopt the old till DB.
  const catalogReset = beginCatalogOnlyReset();
  let dataDir = catalogReset.dataDir;
  if (catalogReset.active) firstRunDataDir = dataDir;
  fs.mkdirSync(dataDir, { recursive: true });
  writeLog(`data dir: ${dataDir}`);
  if (catalogReset.active) writeLog("catalog-only clean start selected; old local data will be removed only after catalog verification");

  // The enrollment card and the sync worker both read the cloud settings from the data
  // folder, but a fresh install only carries the copy inside the package. Put it there once,
  // so pairing works without anyone hand-editing a file.
  try {
    const shippedCloud = app.isPackaged
      ? path.join(process.resourcesPath, "app.asar.unpacked", "device", "seed", "cloud-sync.json")
      : path.join(__dirname, "..", "seed", "cloud-sync.json");
    const workingCloud = path.join(dataDir, "cloud-sync.json");
    if (!fs.existsSync(workingCloud) && fs.existsSync(shippedCloud)) {
      fs.copyFileSync(shippedCloud, workingCloud);
      try { fs.chmodSync(workingCloud, 0o600); } catch (_e) { /* best effort */ }
      writeLog("cloud settings copied into the data folder");
    }
  } catch (e) {
    writeLog(`cloud settings copy failed: ${e && e.message ? e.message : String(e)}`);
  }

  const { startDb } = await importFile(path.join(deviceDir, "db.mjs"));
  const { startDeviceServer } = await importFile(path.join(deviceDir, "server.mjs"));
  const { JWT_SECRET } = await importFile(path.join(deviceDir, "config.mjs"));

  const deviceMigrationsDir = app.isPackaged
    ? path.join(process.resourcesPath, "app.asar.unpacked", "device", "migrations")
    : path.join(__dirname, "..", "migrations");
  let db;
  try {
    ({ db } = await startDb(dataDir, migrationsDir, deviceMigrationsDir));
  } catch (error) {
    const why = error && error.message ? error.message : String(error);
    writeLog(`database failed to open: ${why}`);
    writeLog(`machine: ${machineFacts(dataDir)}`);
    if (firstRunDataDir) throw error;
    const recovered = await recoverDatabase(dataDir, migrationsDir, deviceMigrationsDir, deviceDir);
    if (!recovered) throw error;
    db = recovered.db;
    dataDir = recovered.dataDir;
  }
  dbHandle = db;
  writeLog("database up");

  // Recovery may select a new/alternate data folder. Ensure the active folder also
  // has the shipped cloud configuration used by login and the background sync worker.
  try {
    const activeCloud = path.join(dataDir, "cloud-sync.json");
    const shippedCloud = path.join(deviceDir, "seed", "cloud-sync.json");
    if (!fs.existsSync(activeCloud) && fs.existsSync(shippedCloud)) {
      fs.copyFileSync(shippedCloud, activeCloud);
      try { fs.chmodSync(activeCloud, 0o600); } catch (_e) { /* best effort */ }
      writeLog("cloud settings copied into the active recovered data folder");
    }
  } catch (e) {
    writeLog(`cloud settings recovery copy failed: ${e && e.message ? e.message : String(e)}`);
  }

  // Bartika build only: the installer carries the shop's real data and it loads once,
  // into a fresh database, so the app opens with the real catalog, invoices and accounts.
  try {
    const { seedIfEmpty } = await importFile(path.join(deviceDir, "seed.mjs"));
    const seedDir = app.isPackaged
      ? path.join(process.resourcesPath, "app.asar.unpacked", "device", "seed")
      : path.join(__dirname, "..", "seed");
    const seed = await seedIfEmpty(db, path.join(seedDir, "bartika-seed.json"), dataDir);
    if (seed.seeded) writeLog(`seeded real shop data: ${JSON.stringify(seed.loaded)}`);
    else writeLog(`seed not loaded: ${seed.reason || "database already had data"}`);
  } catch (e) {
    writeLog(`seed failed: ${e && e.message ? e.message : String(e)}`);
  }

  // A public build carries no shop data. If the database is still empty, pull the shop
  // snapshot from the cloud once (and keep trying if the first run has no internet).
  try {
    const { bootstrapFromCloud, startBootstrapRetry } = await importFile(path.join(deviceDir, "bootstrap.mjs"));
    const cloudSeed = app.isPackaged
      ? path.join(process.resourcesPath, "app.asar.unpacked", "device", "seed")
      : path.join(__dirname, "..", "seed");
    const configPath = path.join(cloudSeed, "cloud-sync.json");
    const finishCatalogReset = () => catalogReset.active
      ? finalizeCatalogOnlyReset(db, dataDir, writeLog)
      : Promise.resolve(false);
    const first = await bootstrapFromCloud({ db, configPath, dataDir, log: writeLog });
    if (first.loaded) writeLog("first-run catalog snapshot pulled from the cloud");
    else writeLog(`bootstrap not loaded: ${first.reason || "unknown"}`);
    await finishCatalogReset().catch((e) => writeLog(`catalog reset verification failed: ${e && e.message ? e.message : e}`));
    if (!first.loaded) {
      startBootstrapRetry({
        db, configPath, dataDir, log: writeLog,
        onLoaded: async (result) => {
          if (result.loaded || result.mode === "accounts_only") await finishCatalogReset();
        },
      });
    }
  } catch (e) {
    writeLog(`bootstrap failed: ${e && e.message ? e.message : String(e)}`);
  }
  const cloudSeedForLogin = path.join(dataDir, "cloud-sync.json");
  const { readCloudConfig, registerInstall } = await importFile(path.join(deviceDir, "sync.mjs"));
  const cloudLogin = async (email, password) => {
    let cfg = readCloudConfig(cloudSeedForLogin, path.join(dataDir, "cloud-token.json"));
    if (!cfg || !cfg.token) {
      writeLog("cloud login unavailable: device enrollment required");
      return null;
    }

    const attempt = async () => {
      const response = await fetch(`${cfg.url}/api/device/login`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-device-token": cfg.token },
        body: JSON.stringify({ email, password }),
        signal: AbortSignal.timeout(15000),
      });
      const body = await response.json().catch(() => null);
      return { response, body };
    };

    try {
      let result = await attempt();
      // The API uses 401 for both a bad password and a revoked device token. Its JSON
      // body distinguishes them; only rotate the token for an actual device-auth failure.
      if (result.response.status === 401 && result.body && result.body.error === "unauthorized") {
        writeLog("cloud login rejected the saved device token; trying to renew this install");
        const token = await registerInstall({ config: cfg, dataDir, log: writeLog });
        if (!token) return null;
        cfg = { ...cfg, token };
        result = await attempt();
      }
      if (result.response.status === 401 && result.body && result.body.ok === false) return false;
      if (!result.response.ok) {
        writeLog(`cloud login unavailable: HTTP ${result.response.status} ${JSON.stringify(result.body || {}).slice(0, 180)}`);
        return null;
      }
      return Boolean(result.body && result.body.ok);
    } catch (error) {
      writeLog(`cloud login request failed: ${error && error.message ? error.message : error}`);
      return null;
    }
  };
  // Deposit proofs live on the shop's Cloudinary, whose secret must never ship inside an
  // installer. The local proof route asks the shop server for the picture using this
  // install's own device token instead; these two values are all it needs.
  const applyProofCloudEnv = async () => {
    try {
      const { readCloudConfig } = await importFile(path.join(deviceDir, "sync.mjs"));
      const cfg = readCloudConfig(path.join(dataDir, "cloud-sync.json"), path.join(dataDir, "cloud-token.json"));
      if (cfg && cfg.token) {
        process.env.BARTIKA_DEVICE_TOKEN = cfg.token;
        process.env.BARTIKA_CLOUD_URL = cfg.url;
      }
    } catch (e) {
      writeLog(`proof cloud env not set: ${e && e.message ? e.message : String(e)}`);
    }
  };
  await applyProofCloudEnv();
  process.env.BARTIKA_DATA_DIR = dataDir;
  const proofEnvTimer = setInterval(applyProofCloudEnv, 60000);
  if (proofEnvTimer.unref) proofEnvTimer.unref();

  await startDeviceServer(db, dataDir, { cloudLogin });
  writeLog("device server up");

  // Keep every recent proof image on this machine, so a receipt still shows and prints with
  // no connection. A minute after startup, then every 15 minutes; it never blocks the till.
  const sweepProofs = async () => {
    try {
      if (!process.env.BARTIKA_DEVICE_TOKEN || !process.env.BARTIKA_CLOUD_URL) return;
      const rows = await db.query(
        "select id, deposit_proof_url from public.online_orders where deposit_proof_url like 'cld:%' order by created_at desc limit 60",
      );
      if (!rows.rows.length) return;
      const res = await fetch(`http://127.0.0.1:${process.env.PORT || NEXT_PORT}/api/device/proof-prefetch`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-local-sweep": process.env.DEVICE_CODE || "" },
        body: JSON.stringify({ orders: rows.rows.map((r) => ({ id: r.id, proof: r.deposit_proof_url })) }),
        signal: AbortSignal.timeout(120000),
      });
      writeLog(`proof sweep: ${res.status} ${await res.text().catch(() => "")}`);
    } catch (e) {
      writeLog(`proof sweep failed: ${e && e.message ? e.message : String(e)}`);
    }
  };
  setTimeout(sweepProofs, 60000);
  const proofSweepTimer = setInterval(sweepProofs, 15 * 60000);
  if (proofSweepTimer.unref) proofSweepTimer.unref();

  // Outbox -> cloud sync. Offline it simply retries; the till never waits for it.
  try {
    const { startSync } = await importFile(path.join(deviceDir, "sync.mjs"));
    startSync({ db, configPath: path.join(dataDir, "cloud-sync.json"), dataDir, log: writeLog });
  } catch (e) {
    writeLog(`sync not started: ${e && e.message ? e.message : String(e)}`);
  }

  const { spawn } = require("node:child_process");
  await clearStalePostgrest();
  const confPath = path.join(dataDir, "postgrest.conf");
  fs.writeFileSync(confPath, [
    `db-uri = "postgres://authenticator@127.0.0.1:5433/postgres?sslmode=disable"`,
    `db-schemas = "public"`,
    `db-anon-role = "anon"`,
    `db-pool = 1`,
    // PGlite is a single session: PostgREST's prepared statements collide on it
    // ("prepared statement \"0\" already exists", 42P05) and it then loses the config.
    `db-prepared-statements = false`,
    `db-channel-enabled = false`,
    `jwt-secret = "${JWT_SECRET}"`,
    `server-port = 3001`,
  ].join("\n"));
  const postgrestBin = app.isPackaged
    ? path.join(process.resourcesPath, "bin", process.platform === "win32" ? "postgrest.exe" : "postgrest")
    : path.join(__dirname, "..", "bin", "postgrest");
  postgrestChild = spawn(postgrestBin, [confPath], { stdio: ["ignore", "pipe", "pipe"] });
  const pgErrors = [];
  const onPgOutput = (d) => {
    const text = String(d).trim();
    if (!text) return;
    // Our own cleanup issues a ROLLBACK when a probe left a transaction open; Postgres
    // warns "there is no transaction in progress" when there was nothing to roll back.
    if (/WARNING:\s+there is no transaction in progress/i.test(text)) return;
    pgErrors.push(text);
    if (pgErrors.length > 40) pgErrors.shift();
    writeLog(`postgrest: ${text}`);
  };
  postgrestChild.stdout.on("data", onPgOutput);
  postgrestChild.stderr.on("data", onPgOutput);
  postgrestChild.on("error", (e) => {
    if (quitting) return;
    reportFatal("تعذر تشغيل قاعدة البيانات", `ملف قاعدة البيانات مش قادر يبدأ (${e && e.message ? e.message : String(e)}).`);
  });
  postgrestChild.on("exit", (code) => {
    if (quitting) return;
    const why = explainExitCode(code);
    writeLog(`postgrest exited: ${why}`);
    writeLog(`postgrest output before exit:\n${pgErrors.join("\n") || "(no output)"}`);
    reportFatal(
      "تعذر تشغيل قاعدة البيانات",
      `البرنامج مش قادر يشغّل قاعدة البيانات المحلية (كود ${why}). اقفل البرنامج وافتحه تاني، ولو الرسالة رجعت ابعت ملف startup.log.`,
    );
  });
  writeLog("postgrest spawned");

  // Next.js production server, same process. Packaged uses the standalone build;
  // dev uses next's programmatic API against the repo.
  // The code this machine reserves invoice blocks under (same value the sync loop sends), so a
  // sale pushed from this device can be checked against this device's own block.
  try {
    const idFile = path.join(dataDir, "install-id.txt");
    let id = "";
    try { if (fs.existsSync(idFile)) id = fs.readFileSync(idFile, "utf8").trim(); } catch (_e) { id = ""; }
    if (!id) { id = require("node:crypto").randomUUID(); fs.writeFileSync(idFile, id, { mode: 0o600 }); }
    process.env.DEVICE_CODE = id.replace(/-/g, "").slice(0, 20);
  } catch (_e) { /* unset: create_sale then only checks the number belongs to a shop block */ }
  process.env.DEVICE_LOCAL = "1";
  process.env.PORT = String(NEXT_PORT);
  process.env.HOSTNAME = "127.0.0.1";
  const { anonKey } = await importFile(path.join(deviceDir, "config.mjs"));
  process.env.NEXT_PUBLIC_SUPABASE_URL = APP_ORIGIN;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anonKey();

  if (app.isPackaged) {
    const serverPath = path.join(process.resourcesPath, "next-standalone", "server.js");
    writeLog(`starting standalone next: ${serverPath}`);
    require(serverPath);
  } else {
    const next = require("next");
    const nextApp = next({ dev: false, dir: path.join(__dirname, "..", ".."), hostname: "127.0.0.1", port: NEXT_PORT });
    await nextApp.prepare();
    const handle = nextApp.getRequestHandler();
    require("node:http").createServer((req, res) => handle(req, res)).listen(NEXT_PORT, "127.0.0.1");
  }
  writeLog("next up");
}

async function waitForOrigin() {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${APP_ORIGIN}/dashboard`, { method: "GET" });
      if (res.status < 500) return true;
    } catch (_e) { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

// ---- Updates -------------------------------------------------------------------------
// The app carries its own copy of the site, so a web fix only reaches the counter when the
// bundled copy is replaced. electron-updater does that quietly: it checks on launch and every
// few hours, downloads in the background, and then asks before restarting. It never restarts on
// its own, because a restart during a sale would lose the cart.
function updateFeedUrl() {
  // The feed comes from config, never from code: BARTIKA_UPDATE_URL, or update.json in the
  // data folder for a one-off change, or the app-update.yml electron-builder writes next to
  // the exe when no override is set.
  if (process.env.BARTIKA_UPDATE_URL) return process.env.BARTIKA_UPDATE_URL;
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(dataDir, "update.json"), "utf8"));
    if (cfg && typeof cfg.url === "string" && cfg.url) return cfg.url;
  } catch (_e) { /* no override */ }
  return "";
}

function startAutoUpdate() {
  if (!app.isPackaged) return;
  let updater;
  try {
    ({ autoUpdater: updater } = require("electron-updater"));
  } catch (e) {
    writeLog(`updater unavailable: ${e && e.message}`);
    return;
  }
  const feed = updateFeedUrl();
  if (feed) updater.setFeedURL({ provider: "generic", url: feed });
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.logger = { info: writeLog, warn: writeLog, error: writeLog, debug: () => {} };
  updater.on("error", (e) => writeLog(`update error: ${e && e.message}`));
  updater.on("update-available", (info) => writeLog(`update available: ${info && info.version}`));
  updater.on("update-not-available", () => writeLog("update: up to date"));
  updater.on("update-downloaded", async (info) => {
    writeLog(`update downloaded: ${info && info.version}`);
    const box = await dialog.showMessageBox({
      type: "info",
      buttons: ["إعادة التشغيل الآن", "لاحقًا"],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: "تحديث جاهز",
      message: "التحديث جاهز — أعد التشغيل للتثبيت",
      detail: `النسخة ${(info && info.version) || ""} اتنزلت. لو عندك بيعة مفتوحة اختار «لاحقًا»؛ هيتثبت لما تقفل البرنامج.`,
    });
    if (box.response === 0) updater.quitAndInstall(false, true);
  });
  const check = () => {
    try {
      updater.checkForUpdates().catch((e) => writeLog(`update check failed: ${e && e.message}`));
    } catch (e) {
      writeLog(`update check failed: ${e && e.message}`);
    }
  };
  setTimeout(check, 20000);
  setInterval(check, 4 * 60 * 60 * 1000);
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    title: "BARTIKA JEANS",
    width: 1366,
    height: 820,
    minWidth: 1100,
    minHeight: 700,
    autoHideMenuBar: true,
    backgroundColor: "#0f172a",
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(APP_ORIGIN)) return { action: "allow" };
    shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.maximize();
  writeLog("window created, loading app");
  // The device product is the management app; /login redirects to /setup on first run.
  await mainWindow.loadURL(`${APP_ORIGIN}/dashboard`);
  mainWindow.on("closed", () => { mainWindow = null; });
}

// A second launch (double click while the first is still starting or open) must not
// fight over the ports and the database: focus the running window and exit.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  app.on("second-instance", () => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
  });
}

// The exe and the code inside it must come from the same build. A half-copied folder
// (an old file the uninstaller could not delete, or a partial update) is what made a
// fresh install keep launching yesterday's code, so refuse to run in that state.
function assertSameBuild() {
  if (!app.isPackaged) return;
  const stampPath = path.join(process.resourcesPath, "version.txt");
  let stamped = "";
  try { stamped = fs.readFileSync(stampPath, "utf8").trim(); } catch (_e) { stamped = ""; }
  const mine = app.getVersion();
  if (stamped && stamped !== mine) {
    writeLog(`REFUSED: build stamp ${stamped} does not match app version ${mine}`);
    dialog.showErrorBox(
      "نسخة ناقصة أو قديمة",
      `الملفات اللي في مجلد التثبيت مش من نفس الإصدار (${mine} مقابل ${stamped}).\n\n` +
        "ثبّت النسخة الأخيرة من جديد، ولو الرسالة ظهرت تاني امسح مجلد التثبيت بعد إغلاق البرنامج.",
    );
    app.exit(1);
    return false;
  }
  return true;
}

// Ports this app owns. 3001 is handled separately: clearStalePostgrest kills a leftover
// postgrest from a dead session. The others can be held by a different program, and then
// the launch used to die with a generic message that told the shop nothing.
const OWNED_PORTS = [3100, 5433, 3002];

function portIsFree(port) {
  return new Promise((resolve) => {
    const srv = require("node:net").createServer();
    srv.once("error", (e) => resolve(e && e.code === "EADDRINUSE" ? false : true));
    srv.once("listening", () => srv.close(() => resolve(true)));
    try { srv.listen(port, "127.0.0.1"); } catch (_e) { resolve(true); }
  });
}

// Best effort: name the program holding the port so the message is actionable.
async function whoHoldsPort(port) {
  if (process.platform !== "win32") return "";
  const { execFile } = require("node:child_process");
  const run = (cmd, args) => new Promise((r) => {
    try { execFile(cmd, args, { timeout: 4000, windowsHide: true }, (err, out) => r(err ? "" : String(out))); }
    catch (_e) { r(""); }
  });
  const netstat = await run("netstat", ["-ano", "-p", "TCP"]);
  const line = netstat.split(/\r?\n/).find((l) => l.includes(`:${port} `) && /LISTENING/i.test(l));
  const pid = line ? line.trim().split(/\s+/).pop() : "";
  if (!pid) return "";
  const tasks = await run("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]);
  const name = (tasks.split(",")[0] || "").replace(/"/g, "").trim();
  return name && !/^INFO/i.test(name) ? `${name} (PID ${pid})` : `PID ${pid}`;
}

async function assertPortsFree() {
  const busy = [];
  for (const port of OWNED_PORTS) {
    if (!(await portIsFree(port))) busy.push(port);
  }
  if (!busy.length) return true;
  const holders = [];
  for (const port of busy) {
    const who = await whoHoldsPort(port);
    holders.push(who ? `${port} - ${who}` : String(port));
  }
  writeLog(`startup refused: port(s) busy: ${holders.join(", ")}`);
  dialog.showErrorBox(
    "البرنامج مش قادر يبدأ",
    "فيه برنامج تاني واخد منفذ البرنامج شغال عليه:\n" +
      holders.join("\n") +
      "\n\nاقفل البرنامج التاني (أو أعد تشغيل الويندوز لو مش عارف هو إيه) وافتح المحل تاني." +
      `\n\nملف السجل: ${logFilePath || "startup.log"}`,
  );
  return false;
}

app.whenReady().then(async () => {
  logFilePath = resolveLogPath();
  writeLog(`app ready, version ${app.getVersion()}, ${process.resourcesPath}`);
  if (!assertSameBuild()) return;
  if (!(await assertPortsFree())) { app.exit(1); return; }
  try {
    await startStack();
  } catch (error) {
    const detail = error && error.message ? error.message : String(error || "خطأ غير معروف");
    if (firstRunDataDir) {
      try {
        fs.rmSync(firstRunDataDir, { recursive: true, force: true });
        writeLog(`first run failed, removed the half-initialised database at ${firstRunDataDir}`);
      } catch (e) {
        writeLog(`first run failed and the half-initialised database could not be removed: ${e && e.message}`);
      }
    }
    reportFatal("تعذر تشغيل البرنامج", `قاعدة البيانات أو الخدمات ما اشتغلتش: ${detail}`);
    return;
  }
  if (!(await waitForOrigin())) {
    reportFatal("تعذر فتح البرنامج", "الخدمة الداخلية ما ردّتش خلال 60 ثانية. اقفل البرنامج وافتحه تاني.");
    return;
  }
  await createWindow();
  startAutoUpdate();
});

app.on("window-all-closed", () => { app.quit(); });

let closed = false;
app.on("before-quit", (event) => {
  quitting = true;
  if (closed) return;
  event.preventDefault();
  closed = true;
  try { if (postgrestChild) postgrestChild.kill(); } catch (_e) { /* already gone */ }
  // Let the local database finish writing before the process ends.
  Promise.race([
    dbHandle ? dbHandle.close().catch(() => {}) : Promise.resolve(),
    new Promise((r) => setTimeout(r, 5000)),
  ]).then(() => app.exit(0));
});
