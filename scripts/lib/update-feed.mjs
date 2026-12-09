/**
 * Reads and checks the latest.yml that electron-builder writes next to an installer.
 *
 * electron-updater reads this file to decide whether a newer build exists, then downloads the
 * file it names and checks it against the sha512 in the same file. A feed that is missing a
 * field, or whose hashes do not have the shape electron-updater expects, fails silently on the
 * customer's machine: the app just says "up to date" forever. So the publish step validates it
 * before anything is uploaded, and a test keeps the validator honest.
 */
import yaml from "js-yaml";

const SHA512 = /^[A-Za-z0-9+/]+={0,2}$/;

export function parseLatestYml(text) {
  let doc;
  try {
    doc = yaml.load(text);
  } catch (e) {
    return { ok: false, error: `not valid yaml: ${e && e.message ? e.message : e}` };
  }
  if (!doc || typeof doc !== "object") return { ok: false, error: "empty feed" };
  if (typeof doc.version !== "string" || !doc.version.trim()) {
    return { ok: false, error: "version is missing" };
  }
  if (!Array.isArray(doc.files) || doc.files.length === 0) {
    return { ok: false, error: "files[] is missing or empty" };
  }
  for (const file of doc.files) {
    if (!file || typeof file.url !== "string" || !file.url) {
      return { ok: false, error: "a files[] entry has no url" };
    }
    if (typeof file.sha512 !== "string" || !SHA512.test(file.sha512)) {
      return { ok: false, error: `files[] entry ${file.url} has no usable sha512` };
    }
    if (!Number.isInteger(file.size) || file.size <= 0) {
      return { ok: false, error: `files[] entry ${file.url} has no usable size` };
    }
  }
  const path = typeof doc.path === "string" && doc.path ? doc.path : doc.files[0].url;
  const sha512 = typeof doc.sha512 === "string" && doc.sha512 ? doc.sha512 : doc.files[0].sha512;
  if (!SHA512.test(sha512)) return { ok: false, error: "top-level sha512 is missing" };
  return {
    ok: true,
    feed: {
      version: doc.version.trim(),
      path,
      sha512,
      files: doc.files.map((f) => ({ url: f.url, sha512: f.sha512, size: f.size })),
      releaseDate: typeof doc.releaseDate === "string" ? doc.releaseDate : null,
    },
  };
}

/** Compares two dotted versions: negative when a < b, 0 when equal, positive when a > b. */
export function compareVersions(a, b) {
  const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}
