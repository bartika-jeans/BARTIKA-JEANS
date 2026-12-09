#!/usr/bin/env node
// Build gate for the packaged app: every value it ships belongs to the new stack, and nothing
// from the old project, the old domains or the old accounts is anywhere inside the package.
// Runs after electron-builder, before the installer is published.
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const dist = path.join(root, "device/electron/dist");
const R = path.join(dist, "win-unpacked", "resources");
const fail = [];
const pass = [];
const read = (p) => fs.readFileSync(p, "utf8");
const want = (condition, ok, bad) => (condition ? pass.push(ok) : fail.push(bad));

const SITE = "https://bartika-jeans.vercel.app";
const SUPABASE = "https://rhrwdrqrmqsuoaujhwuo.supabase.co";
const FEED = "https://github.com/bartika-jeans/BARTIKA-JEANS/releases/latest/download";
const pkg = JSON.parse(read(path.join(root, "device/electron/package.json")));

// 1. the cloud address the device registers and syncs through
const seedPath = path.join(R, "app.asar.unpacked/device/seed/cloud-sync.json");
if (!fs.existsSync(seedPath)) fail.push(`missing ${path.relative(root, seedPath)}`);
else {
  const seed = JSON.parse(read(seedPath));
  want(seed.url === SITE, `cloud-sync.json points at ${seed.url}`, `cloud-sync.json url is ${seed.url}, expected ${SITE}`);
  want(Boolean(seed.device), `cloud-sync.json names the device "${seed.device}"`, "cloud-sync.json carries no device name");
}

// 2. the site URL, the Supabase URL and the public anon key inside the bundled offline POS copy.
// public/ ships at next-standalone/public, and the app keeps a second copy of the fallback page.
const offlineConfigs = [];
const collect = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(full);
    else if (entry.name === "offline-config.js") offlineConfigs.push(full);
  }
};
collect(path.join(dist, "win-unpacked"));
want(offlineConfigs.length > 0, `found ${offlineConfigs.length} bundled offline-config.js`, "no bundled offline-config.js anywhere in the package");
for (const offPath of offlineConfigs) {
  const where = path.relative(root, offPath);
  const off = read(offPath);
  want(off.includes(SITE), `${where}: siteBaseUrl is ${SITE}`, `${where}: does not carry ${SITE}`);
  want(off.includes(SUPABASE), `${where}: supabaseUrl is ${SUPABASE}`, `${where}: does not carry ${SUPABASE}`);
  const anon = /supabaseAnonKey:\s*"([^"]+)"/.exec(off);
  want(Boolean(anon && anon[1].split(".").length === 3), `${where}: carries a public anon key (JWT shape)`, `${where}: carries no usable anon key`);
  if (anon) {
    try {
      const payload = JSON.parse(Buffer.from(anon[1].split(".")[1], "base64url").toString("utf8"));
      want(
        payload.role === "anon" && payload.ref === "rhrwdrqrmqsuoaujhwuo",
        `${where}: anon key is role=${payload.role} ref=${payload.ref}`,
        `${where}: anon key payload is ${JSON.stringify(payload)}`,
      );
    } catch (e) {
      fail.push(`${where}: anon key payload unreadable: ${e.message}`);
    }
  }
}

// 3. the update feed the app reads
const updPath = path.join(R, "app-update.yml");
if (!fs.existsSync(updPath)) fail.push(`missing ${path.relative(root, updPath)}`);
else {
  const upd = read(updPath);
  want(upd.includes(FEED), `update feed is ${FEED}`, `update feed does not point at ${FEED}: ${upd.trim().split("\n").join(" ")}`);
}

// 3b. the bundled Next server and the module it loads must be in the package. The install test
// found "Cannot find module 'next'" from a package that shipped without it, and that check took
// thirteen minutes; this one takes a second.
const serverJs = path.join(R, "next-standalone/server.js");
const nextPkg = path.join(R, "next-standalone/node_modules/next/package.json");
const reactPkg = path.join(R, "next-standalone/node_modules/react/package.json");
want(fs.existsSync(serverJs), "next-standalone/server.js is packaged", "next-standalone/server.js is missing from the package");
want(fs.existsSync(nextPkg), "next-standalone/node_modules/next is packaged", "next-standalone/node_modules/next is missing: the app would fail at startup with Cannot find module 'next'");
want(fs.existsSync(reactPkg), "next-standalone/node_modules/react is packaged", "next-standalone/node_modules/react is missing");

// 4. version stamp
const stamp = fs.existsSync(path.join(R, "version.txt")) ? read(path.join(R, "version.txt")).trim() : "";
want(stamp === pkg.version, `version stamp is ${stamp}`, `version stamp ${JSON.stringify(stamp)} does not match package version ${pkg.version}`);

// 5. the installer itself is named for this version
const setups = fs.readdirSync(dist).filter((n) => /Setup\.exe$/i.test(n));
want(setups.length === 1 && setups[0].includes(pkg.version), `installer is ${setups[0] || "missing"}`, `expected one Setup.exe named for ${pkg.version}, found ${setups.join(", ") || "none"}`);

// 6. no trace of the old project, the old domains or the old accounts anywhere in the package
const FORBIDDEN = [
  "ltmjpqpuqaknnfjdgflp",
  "bartika-jeans-old",
  "bartikajeansstore",
  "bartika-jeans-henna",
  "bartika-jeans-six",
  "bartikastore321",
  "bartikajeansbartikastore",
];
const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile()) files.push(full);
  }
};
walk(path.join(dist, "win-unpacked"));
let scanned = 0;
for (const file of files) {
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch (_e) {
    continue;
  }
  scanned += 1;
  for (const token of FORBIDDEN) {
    if (buf.includes(token)) fail.push(`old value "${token}" found in ${path.relative(root, file)}`);
  }
}
pass.push(`scanned ${scanned} packaged files for ${FORBIDDEN.length} old values`);

for (const line of pass) console.log(`PASS: ${line}`);
for (const line of fail) console.log(`FAIL: ${line}`);
if (fail.length) {
  console.error(`\nPACKAGED VALUE AUDIT FAILED (${fail.length}):\n - ${fail.join("\n - ")}`);
  process.exit(1);
}
console.log(`\npackaged value audit ok: ${pass.length} checks`);
