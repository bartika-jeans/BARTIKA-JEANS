// Fails when a module the device server imports would not exist in the packaged app.
//
//   node scripts/audit-device-imports.mjs                 # check the source tree
//   node scripts/audit-device-imports.mjs <packaged dir>  # check an extracted app.asar.unpacked/device
//
// 2.0.8 shipped without device/licence.mjs and the till refused to start with
// "Cannot find module ... device/licence.mjs". A relative import that does not resolve
// is a build error, not a runtime surprise, so this runs before packaging.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, "device");
const IMPORT_RE = /(?:^|\n)\s*(?:import|export)[^;\n]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)/g;

const missing = [];
const seen = new Set();

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "electron" || entry.name === "bin") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith(".mjs") || entry.name.endsWith(".js") || entry.name.endsWith(".cjs")) check(full);
  }
}

function check(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const src = fs.readFileSync(file, "utf8");
  for (const m of src.matchAll(IMPORT_RE)) {
    const spec = m[1] || m[2] || m[3];
    if (!spec || !spec.startsWith(".")) continue;
    const resolved = path.resolve(path.dirname(file), spec);
    const candidates = [resolved, `${resolved}.mjs`, `${resolved}.js`, path.join(resolved, "index.mjs")];
    const hit = candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
    if (!hit) {
      missing.push(`${path.relative(target, file)} -> ${spec}`);
      continue;
    }
    if (hit.endsWith(".mjs") || hit.endsWith(".js") || hit.endsWith(".cjs")) check(hit);
  }
}

walk(target);

// Files the modules read at runtime and that therefore have to be packaged too.
const required = [path.join(target, "licence-public-key.txt")];
for (const rel of required) {
  if (!fs.existsSync(rel)) missing.push(`missing runtime file: ${path.relative(target, rel)}`);
}

if (missing.length) {
  console.error(`[imports] ${missing.length} unresolved reference(s) under ${target}:`);
  for (const line of missing) console.error(`  ${line}`);
  process.exit(1);
}
console.log(`[imports] ${seen.size} module(s) checked under ${target}: every relative import resolves.`);
