// Device licence keys.
//
// A key is a short signed string the seller prints and the buyer pastes into the app:
//
//   BJK1.<payload>.<signature>
//
// payload    base64url of JSON: { v, shop, buyer, issued, expires?, edition? }
// signature  base64url of an Ed25519 signature over the ASCII "BJK1.<payload>"
//
// The seller holds a 32-byte Ed25519 private key outside the repository; the build
// carries only the matching 32-byte public key in device/licence-public-key.txt.
// Nothing here needs a network call: the app verifies offline.
import fs from "node:fs";
import path from "node:path";
import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { fileURLToPath } from "node:url";

const PREFIX = "BJK1";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_KEY_FILE = path.join(HERE, "licence-public-key.txt");

// Ed25519 raw keys are 32 bytes; DER wraps them with a fixed prefix.
const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

function publicKeyFromRaw(raw) {
  const bytes = Buffer.from(String(raw).trim(), "base64url");
  if (bytes.length !== 32) throw new Error("public key must be 32 bytes");
  return createPublicKey({ key: Buffer.concat([SPKI_PREFIX, bytes]), format: "der", type: "spki" });
}

function privateKeyFromRaw(raw) {
  const bytes = Buffer.from(String(raw).trim(), "base64url");
  if (bytes.length !== 32) throw new Error("private key must be 32 bytes");
  return createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, bytes]), format: "der", type: "pkcs8" });
}

/** The public key this build was sealed with, or "" when the build carries none. */
export function readEmbeddedPublicKey() {
  try {
    return fs.readFileSync(PUBLIC_KEY_FILE, "utf8").trim();
  } catch {
    return "";
  }
}

/** Seller side: turn a payload into the key string the buyer pastes in. */
export function signLicence(payload, privateKeyRaw) {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signed = `${PREFIX}.${body}`;
  const signature = sign(null, Buffer.from(signed, "utf8"), privateKeyFromRaw(privateKeyRaw)).toString("base64url");
  return `${signed}.${signature}`;
}

/**
 * Buyer side: check a key against the public key in the build.
 * Returns { valid, reason, payload }. reason is "" when valid, otherwise one of the
 * codes the app turns into an Arabic message.
 */
export function verifyLicence(key, publicKeyRaw) {
  const text = String(key || "").trim();
  if (!text) return { valid: false, reason: "missing", payload: null };

  const parts = text.split(".");
  if (parts.length !== 3 || parts[0] !== PREFIX) return { valid: false, reason: "malformed", payload: null };

  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return { valid: false, reason: "malformed", payload: null };
  }
  if (!payload || typeof payload !== "object") return { valid: false, reason: "malformed", payload: null };

  if (payload.v !== 1) return { valid: false, reason: "unsupported-version", payload };
  if (!payload.shop || typeof payload.shop !== "string" || !payload.shop.trim()) {
    return { valid: false, reason: "no-shop-name", payload };
  }

  const raw = publicKeyRaw === undefined ? readEmbeddedPublicKey() : String(publicKeyRaw || "").trim();
  if (!raw) return { valid: false, reason: "no-public-key", payload };

  let ok = false;
  try {
    ok = verify(
      null,
      Buffer.from(`${parts[0]}.${parts[1]}`, "utf8"),
      publicKeyFromRaw(raw),
      Buffer.from(parts[2], "base64url"),
    );
  } catch {
    ok = false;
  }
  if (!ok) return { valid: false, reason: "bad-signature", payload };

  if (payload.expires) {
    const when = Date.parse(`${payload.expires}T23:59:59Z`);
    if (Number.isNaN(when)) return { valid: false, reason: "bad-expiry", payload };
    if (Date.now() > when) return { valid: false, reason: "expired", payload };
  }

  return { valid: true, reason: "", payload };
}
