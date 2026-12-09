#!/usr/bin/env node
/**
 * Writes latest.yml for a built installer.
 *
 * electron-builder writes this file itself, but the Windows installer here is assembled with
 * makensis on Linux (no wine, see docs/updates.md), which does not. The format is small and
 * fixed, so it is generated from the file that actually ships:
 *
 *   node scripts/make-latest-yml.mjs --exe device/electron/dist/BARTIKA-JEANS-2.0.2-Windows-Setup.exe --version 2.0.2
 *
 * sha512 is base64 of the file's sha512 digest, which is what electron-updater checks.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const get = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const exe = get("exe", "");
const version = get("version", "");
if (!exe || !version) {
  console.error("usage: make-latest-yml.mjs --exe <installer.exe> --version <x.y.z> [--out <dir>]");
  process.exit(2);
}
if (!fs.existsSync(exe)) {
  console.error(`no such file: ${exe}`);
  process.exit(2);
}
const name = path.basename(exe);
const bytes = fs.readFileSync(exe);
const sha512 = crypto.createHash("sha512").update(bytes).digest("base64");
const outDir = get("out", path.dirname(exe));
const out = path.join(outDir, "latest.yml");
const text = [
  `version: ${version}`,
  "files:",
  `  - url: ${name}`,
  `    sha512: ${sha512}`,
  `    size: ${bytes.length}`,
  `path: ${name}`,
  `sha512: ${sha512}`,
  `releaseDate: '${new Date().toISOString()}'`,
  "",
].join("\n");
fs.writeFileSync(out, text);
console.log(`wrote ${out}`);
console.log(`  ${name}  ${bytes.length} bytes  sha512 ${sha512.slice(0, 16)}...`);
