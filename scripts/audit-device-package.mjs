#!/usr/bin/env node
// Build gate for the Windows installer. Fails if the packaged output cannot start:
//  1. package audit: every bare module the device layer and the Next server load must
//     resolve from where the installed app will run them.
//  2. path audit: no dynamic import() of a raw filesystem path (Windows "d:" protocol bug).
// Run after electron-builder, before makensis.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const R = path.join(root, "device/electron/dist/win-unpacked/resources");
const fail = [];

// 2. path audit on the sources that ship
const mainSrc = fs.readFileSync(path.join(root, "device/electron/main.cjs"), "utf8");
for (const [i, line] of mainSrc.split("\n").entries()) {
  if (/\bimport\(/.test(line) && !/return import\(pathToFileURL\(/.test(line) && !/^\s*\/\//.test(line))
    fail.push(`main.cjs:${i + 1} dynamic import without pathToFileURL: ${line.trim()}`);
}
for (const f of fs.readdirSync(path.join(root, "device")).filter((n) => n.endsWith(".mjs") && n !== "main.mjs")) {
  const src = fs.readFileSync(path.join(root, "device", f), "utf8");
  for (const m of src.matchAll(/\bimport\(([^)]*)\)/g))
    if (!/^["']\.\//.test(m[1].trim())) fail.push(`device/${f}: dynamic import of a computed path: ${m[0]}`);
}

// 1. package audit
const need = [];
const unpacked = path.join(R, "app.asar.unpacked");
for (const f of fs.readdirSync(path.join(unpacked, "device")).filter((n) => n.endsWith(".mjs"))) {
  const src = fs.readFileSync(path.join(unpacked, "device", f), "utf8");
  for (const m of src.matchAll(/(?:from\s+|import\(\s*|require\(\s*)["']([^"'./][^"']*)["']/g)) need.push({ from: path.join(unpacked, "device", f), spec: m[1] });
}
const standalone = path.join(R, "next-standalone");
const serverSrc = fs.readFileSync(path.join(standalone, "server.js"), "utf8");
for (const m of serverSrc.matchAll(/require\(\s*["']([^"'./][^"']*)["']\s*\)/g)) need.push({ from: path.join(standalone, "server.js"), spec: m[1] });
need.push({ from: path.join(standalone, "server.js"), spec: "next" });
need.push({ from: path.join(standalone, "server.js"), spec: "react" });
need.push({ from: path.join(standalone, "server.js"), spec: "react-dom" });
const seen = new Set();
for (const { from, spec } of need) {
  if (spec.startsWith("node:") || createRequire(import.meta.url).resolve.paths(spec) === null) continue;
  const base = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
  const key = from + "|" + base;
  if (seen.has(key)) continue; seen.add(key);
  const dirs = [];
  for (let d = path.dirname(from); ; d = path.dirname(d)) { dirs.push(path.join(d, "node_modules", base)); if (d === path.dirname(d)) break; }
  // inside the installer only these roots exist: the module must be under the app's own tree
  const inTree = dirs.filter((d) => d.startsWith(R));
  if (!inTree.some((d) => fs.existsSync(path.join(d, "package.json")))) fail.push(`missing from installer: "${base}" (needed by ${path.relative(R, from)})`);
}
const pkgVersion = JSON.parse(fs.readFileSync(path.join(root, "device/electron/package.json"), "utf8")).version;
const stamp = fs.existsSync(path.join(R, "version.txt")) ? fs.readFileSync(path.join(R, "version.txt"), "utf8").trim() : "";
if (stamp !== pkgVersion) fail.push(`version stamp ${JSON.stringify(stamp)} does not match package version ${pkgVersion}`);
for (const rel of ["next-standalone/server.js", "next-standalone/.next/BUILD_ID", "next-standalone/.next/static", "bin", "app.asar", "version.txt", "app.asar.unpacked/device/seed/cloud-sync.json"])
  if (!fs.existsSync(path.join(R, rel))) fail.push(`missing file: ${rel}`);
if (fs.existsSync(path.join(unpacked, "device/seed/bartika-seed.json"))) fail.push("seed file must not ship in the public installer");

// 3. native dependency audit: every DLL postgrest.exe loads must ship beside it,
//    unless Windows itself provides it. This is what 0xC0000135 was.
const SYS_DLLS = new Set(("kernel32 user32 advapi32 shell32 ole32 rpcrt4 gdi32 winmm ws2_32 ntdll secur32 wldap32 crypt32 bcrypt dbghelp msvcrt ucrtbase normaliz iphlpapi userenv netapi32 psapi version shlwapi comctl32 comdlg32 imm32 dwmapi setupapi cfgmgr32 powrprof winhttp sechost mswsock dnsapi credui oleaut32 propsys wtsapi32 mpr authz gdiplus shcore kernelbase msimg32 oleacc uxtheme").split(" "));
const binDir = path.join(R, "bin");
const present = new Set(fs.readdirSync(binDir).map((f) => f.toLowerCase()));
for (const f of fs.readdirSync(binDir)) {
  if (!/\.(exe|dll)$/i.test(f)) continue;
  let out = "";
  try { out = execFileSync("objdump", ["-p", path.join(binDir, f)], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }); }
  catch (_e) { fail.push(`could not read imports of bin/${f} (objdump missing?)`); continue; }
  for (const m of out.matchAll(/DLL Name:\s*(\S+)/g)) {
    const dep = m[1];
    const base = dep.toLowerCase().replace(/\.dll$/, "");
    if (SYS_DLLS.has(base) || base.startsWith("api-ms-win-") || base.startsWith("ext-ms-")) continue;
    if (!present.has(dep.toLowerCase())) fail.push(`bin/${f} needs ${dep}, which is not shipped in bin/`);
  }
}

if (fail.length) { console.error("PACKAGE AUDIT FAILED:\n - " + fail.join("\n - ")); process.exit(1); }
console.log(`package audit ok: ${seen.size} module links resolved inside the installer tree, path audit ok`);
