#!/usr/bin/env node
/**
 * Copies the offline POS bundle from public/ into the Windows and Android apps.
 *
 * The apps ship their own copy so the fallback screen works with no internet at all: the hosted
 * page cannot be reached, and the site itself may be down. Two transforms are applied to the
 * copies (never to public/):
 *   - links that start with "/" are pointed at the live site, so "العودة للنظام" still works from a
 *     bundled page (a bundled page's own origin has no /pos route);
 *   - the receipt logo is inlined as a data URL, because a receipt rasterised through an SVG
 *     foreignObject cannot load an external image and the canvas would taint.
 *
 * Usage:
 *   node scripts/sync-offline-pos.mjs           rewrite the bundled copies
 *   node scripts/sync-offline-pos.mjs --check   fail if the bundled copies are out of date (CI)
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = join(root, "public");
const check = process.argv.includes("--check");

const configSource = readFileSync(join(publicDir, "offline-config.js"), "utf8");
const baseMatch = configSource.match(/siteBaseUrl:\s*"([^"]+)"/);
if (!baseMatch) {
  console.error("offline-config.js: siteBaseUrl is missing");
  process.exit(1);
}
const siteBase = baseMatch[1].replace(/\/+$/, "");

const thermalLogo = readFileSync(join(publicDir, "thermal-logo.png")).toString("base64");

function rewriteHtml(source) {
  return source.replace(/href="\/(?=["#]|[^/])/g, `href="${siteBase}/`);
}

function rewriteCore(source) {
  return source.split('"/thermal-logo.png"').join(`"data:image/png;base64,${thermalLogo}"`);
}

const files = [
  { name: "offline-pos.html", transform: rewriteHtml },
  { name: "offline-pos.js" },
  { name: "offline-core.js", transform: rewriteCore },
  { name: "offline-config.js" },
  { name: "bartika-logo.webp" },
];

const targets = [
  join(root, "desktop", "windows", "offline-pos"),
  join(root, "android", "app", "src", "main", "assets", "offline-pos"),
];

let stale = 0;
let written = 0;

for (const dir of targets) {
  if (!check) mkdirSync(dir, { recursive: true });
  for (const file of files) {
    const raw = readFileSync(join(publicDir, file.name));
    const content = file.transform ? Buffer.from(file.transform(raw.toString("utf8")), "utf8") : raw;
    const destination = join(dir, file.name);
    const existing = existsSync(destination) ? readFileSync(destination) : null;
    if (existing && existing.equals(content)) continue;
    if (check) {
      const label = destination.slice(root.length + 1);
      console.error(`out of date: ${label}`);
      stale += 1;
      continue;
    }
    writeFileSync(destination, content);
    written += 1;
  }
}

if (check) {
  if (stale) {
    console.error(`\n${stale} bundled offline POS file(s) are out of date. Run: node scripts/sync-offline-pos.mjs`);
    process.exit(1);
  }
  console.log("Bundled offline POS copies match public/.");
} else {
  console.log(`Bundled offline POS: ${written} file(s) written, links point at ${siteBase}.`);
}
