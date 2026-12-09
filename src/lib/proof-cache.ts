import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

/**
 * Proof images kept on the counter machine.
 *
 * The shop's proofs live privately on Cloudinary, which the packaged app cannot read by itself.
 * Once a proof is seen, its bytes are written here under %APPDATA%\shop-device (the folder the
 * installer preserves), so the receipt still shows and still prints with no connection at all.
 * The manifest records which server object each file came from, so a proof that changes on the
 * server is fetched again instead of showing a stale picture.
 */
const MAX_BYTES = 200 * 1024 * 1024;

type Entry = { proof: string; file: string; bytes: number; at: number };
type Manifest = Record<string, Entry>;

export function proofCacheDir(): string | null {
  const base = process.env.BARTIKA_DATA_DIR;
  if (!base) return null;
  return path.join(base, "proofs");
}

function manifestPath(dir: string) {
  return path.join(dir, "manifest.json");
}

function readManifest(dir: string): Manifest {
  try {
    const raw = JSON.parse(fs.readFileSync(manifestPath(dir), "utf8"));
    return raw && typeof raw === "object" ? (raw as Manifest) : {};
  } catch {
    return {};
  }
}

function writeManifest(dir: string, manifest: Manifest) {
  const tmp = `${manifestPath(dir)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(manifest));
  fs.renameSync(tmp, manifestPath(dir));
}

function fileNameFor(proof: string) {
  return `${createHash("sha1").update(proof).digest("hex")}.bin`;
}

/** The cached bytes for this order, or null when the cache does not hold this exact proof. */
export function readCachedProof(orderId: string, proof: string): Buffer | null {
  const dir = proofCacheDir();
  if (!dir) return null;
  const entry = readManifest(dir)[orderId];
  if (!entry || entry.proof !== proof) return null;
  try {
    return fs.readFileSync(path.join(dir, entry.file));
  } catch {
    return null;
  }
}

export function hasCachedProof(orderId: string, proof: string): boolean {
  const dir = proofCacheDir();
  if (!dir) return false;
  const entry = readManifest(dir)[orderId];
  if (!entry || entry.proof !== proof) return false;
  try {
    return fs.statSync(path.join(dir, entry.file)).size > 0;
  } catch {
    return false;
  }
}

/** Keep the newest proofs, drop the oldest files once the folder passes its bound. */
export function evictOldProofs(dir: string, manifest: Manifest) {
  const entries = Object.entries(manifest).sort((a, b) => a[1].at - b[1].at);
  let total = entries.reduce((sum, [, e]) => sum + (e.bytes || 0), 0);
  for (const [orderId, entry] of entries) {
    if (total <= MAX_BYTES) break;
    try {
      fs.unlinkSync(path.join(dir, entry.file));
    } catch {
      /* already gone */
    }
    total -= entry.bytes || 0;
    delete manifest[orderId];
  }
}

export function saveProof(orderId: string, proof: string, bytes: Buffer): boolean {
  const dir = proofCacheDir();
  if (!dir) return false;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const file = fileNameFor(proof);
    fs.writeFileSync(path.join(dir, file), bytes);
    const manifest = readManifest(dir);
    manifest[orderId] = { proof, file, bytes: bytes.byteLength, at: Date.now() };
    evictOldProofs(dir, manifest);
    writeManifest(dir, manifest);
    return true;
  } catch {
    return false;
  }
}
