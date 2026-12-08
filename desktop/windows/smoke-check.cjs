/* eslint-disable @typescript-eslint/no-require-imports -- Node smoke check uses CommonJS. */
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const main = fs.readFileSync(path.join(root, "main.cjs"), "utf8");
const startup = fs.readFileSync(path.join(root, "startup.html"), "utf8");
const offline = fs.readFileSync(path.join(root, "offline.html"), "utf8");

assert.equal(packageJson.devDependencies.electron, "22.3.27", "Windows 7 build must use the last Electron major supporting Windows 7");
assert.ok(packageJson.build.files.includes("startup.html"), "startup.html must be packaged");
assert.ok(packageJson.build.files.includes("offline.html"), "offline.html must be packaged");
assert.equal(packageJson.build.nsis.createDesktopShortcut, true, "installer must create a desktop shortcut");
assert.equal(packageJson.build.nsis.createStartMenuShortcut, true, "installer must create a Start Menu shortcut");
assert.match(main, /app\.disableHardwareAcceleration\(\)/, "legacy GPU acceleration must be disabled");
assert.match(main, /REMOTE_LOAD_TIMEOUT_MS\s*=\s*30000/, "remote startup must have a bounded timeout");
assert.match(main, /isTrustedLocalPage/, "only packaged local startup pages must be allow-listed");
assert.match(main, /render-process-gone/, "renderer crashes must be diagnosed");
assert.match(main, /startup\.log/, "startup diagnostics must be written to a log file");
// The startup sequence shows the window in createMainWindow, then hands over to the hosted app.
// Later show() calls (for example from a notification click) must not change this ordering check.
const firstShow = main.indexOf("mainWindow.show();");
assert.ok(
  firstShow > -1 && firstShow < main.indexOf("setTimeout(startRemoteNavigation"),
  "window must be shown before the remote website is opened"
);
assert.match(main, /bartika:notify/, "native notification handler must exist");
assert.match(startup, /جاري تشغيل البرنامج/, "startup screen must be Arabic and local");
assert.match(offline, /تعذر الاتصال بالمتجر/, "offline fallback must be bundled locally");

assert.ok(packageJson.build.files.includes("preload.cjs"), "preload.cjs must be packaged");
assert.ok(packageJson.build.files.includes("build/icon.ico"), "icon must be packaged");
assert.equal(packageJson.build.win.icon, "build/icon.ico", "installer/app icon must be the brand icon");
assert.ok(fs.existsSync(path.join(root, "build", "icon.ico")), "icon.ico must exist");
assert.match(main, /bartika:print/, "silent print handler must exist");
assert.match(main, /--no-silent-print/, "silent print must be switchable");
assert.match(main, /setFullScreen\(true\)/, "the app must start full screen");
assert.match(main, /input\.key === "F11"/, "F11 must toggle full screen");
assert.match(main, /input\.key === "Escape"/, "Escape must leave full screen");
assert.match(main, /--windowed/, "a windowed start must be available");
// The address now comes from the shop's own settings file, so the production site is pinned there
// and the main process must not carry a second hardcoded copy that could drift from it.
const settingsSource = fs.readFileSync(path.join(root, "settings.cjs"), "utf8");
const settingsPage = fs.readFileSync(path.join(root, "settings.html"), "utf8");
assert.match(settingsSource, /DEFAULT_ORIGIN = "https:\/\/bartika-jeans\.vercel\.app"/, "the built-in address must be the production site");
assert.match(main, /require\("\.\/settings\.cjs"\)/, "the app must read its address from the settings module");
assert.doesNotMatch(main, /const APP_URL = "https:/, "the address must not be hardcoded a second time in main.cjs");
assert.match(main, /safeStorage\.isEncryptionAvailable\(\)/, "the sync token must only be stored when the machine can encrypt it");
assert.match(main, /isSettingsPage/, "only the settings page may read or write the settings");
assert.match(main, /bartika:open-settings/, "the app must offer a way to open the settings screen");
assert.ok(packageJson.build.files.includes("settings.cjs"), "settings.cjs must be packaged");
assert.ok(packageJson.build.files.includes("settings.html"), "settings.html must be packaged");
assert.ok(packageJson.build.files.includes("settings-preload.cjs"), "settings-preload.cjs must be packaged");
assert.match(settingsPage, /dir="rtl"/, "the settings screen must be Arabic and right to left");
assert.match(settingsPage, /DPAPI/, "the settings screen must say the token is encrypted on the device");

assert.ok(packageJson.build.files.includes("reports.cjs"), "reports.cjs must be packaged");
assert.match(main, /bartika:save-report/, "daily report handler must exist");
assert.match(fs.readFileSync(path.join(root, "reports.cjs"), "utf8"), /BARTIKA-Backups/, "reports must save to Documents\\BARTIKA-Backups");

// The offline POS must ship inside the app and open when the site is unreachable or answering errors.
assert.ok(packageJson.build.files.includes("offline-pos/**"), "the bundled offline POS must be packaged");
for (const name of ["offline-pos.html", "offline-pos.js", "offline-core.js", "offline-config.js"]) {
  assert.ok(fs.existsSync(path.join(root, "offline-pos", name)), `bundled offline POS must contain ${name}`);
}
assert.match(main, /offline-pos", "offline-pos\.html"/, "the fallback must open the bundled offline POS");
assert.match(main, /statusCode >= 400/, "a non-2xx answer from the site must count as a failure");
assert.match(main, /onHeadersReceived/, "main-frame response status must be watched");
assert.match(
  fs.readFileSync(path.join(root, "preload.cjs"), "utf8"),
  /location\.protocol === "file:"/,
  "the print bridge must accept the bundled offline POS page"
);
assert.match(
  fs.readFileSync(path.join(root, "offline-pos", "offline-config.js"), "utf8"),
  /supabaseUrl/,
  "the bundled offline POS must carry its Supabase configuration"
);

console.log("Windows desktop smoke checks passed.");
