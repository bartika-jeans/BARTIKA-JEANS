#!/usr/bin/env node
/**
 * Prepares and checks the update feed for one build.
 *
 * electron-builder writes latest.yml next to the installer. This copies that file and the
 * installer it names into one folder, validates the feed, and prints the single upload command
 * for whatever base URL is configured. Nothing here talks to a server: uploading needs the
 * credentials of the host, and those are not this script's business.
 *
 *   BARTIKA_UPDATE_URL=https://<host>/<path> node scripts/publish-update.mjs --dist device/electron/dist --out /tmp/feed
 *
 * Then, for an S3-compatible host (Cloudflare R2, Backblaze, S3):
 *   aws s3 cp /tmp/feed s3://<bucket>/<prefix> --recursive --endpoint-url https://<account>.r2.cloudflarestorage.com
 *
 * The app checks <BARTIKA_UPDATE_URL>/latest.yml, downloads the file it names from the same
 * base, and verifies it against the sha512 in that file.
 */
import fs from "node:fs";
import path from "node:path";
import { parseLatestYml } from "./lib/update-feed.mjs";

const args = process.argv.slice(2);
const get = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const dist = path.resolve(get("dist", "device/electron/dist"));
const out = path.resolve(get("out", path.join(dist, "feed")));
const baseUrl = process.env.BARTIKA_UPDATE_URL || get("url", "");

const ymlPath = path.join(dist, "latest.yml");
if (!fs.existsSync(ymlPath)) {
  console.error(`no latest.yml in ${dist}. Build with the nsis target and a publish config.`);
  process.exit(1);
}
const parsed = parseLatestYml(fs.readFileSync(ymlPath, "utf8"));
if (!parsed.ok) {
  console.error(`latest.yml is not usable: ${parsed.error}`);
  process.exit(1);
}
const { feed } = parsed;

const installer = path.join(dist, feed.path);
if (!fs.existsSync(installer)) {
  console.error(`latest.yml names ${feed.path}, which is not in ${dist}`);
  process.exit(1);
}
const size = fs.statSync(installer).size;
if (size !== feed.files[0].size) {
  console.error(`size mismatch: latest.yml says ${feed.files[0].size}, the file is ${size}`);
  process.exit(1);
}

fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(ymlPath, path.join(out, "latest.yml"));
fs.copyFileSync(installer, path.join(out, feed.path));

console.log(`feed ready in ${out}`);
console.log(`  version ${feed.version}`);
console.log(`  ${feed.path}  ${size} bytes`);
if (baseUrl) {
  console.log(`  the app reads ${baseUrl.replace(/\/$/, "")}/latest.yml`);
  console.log(`\nupload with the host's own tool, for example:`);
  console.log(`  aws s3 cp ${out} s3://<bucket>/<prefix> --recursive --endpoint-url https://<account>.r2.cloudflarestorage.com`);
} else {
  console.log(`\nset BARTIKA_UPDATE_URL to the base URL the app will read, then run this again for the exact upload line`);
}
