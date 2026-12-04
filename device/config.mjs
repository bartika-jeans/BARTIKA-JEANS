// Shared constants and crypto helpers for the local device stack.
//
// Threat model, stated plainly: everything here listens on 127.0.0.1 only and the
// database file sits on the buyer's own machine. A fixed build-time JWT secret is
// therefore NOT what protects the data - anyone with local access can read the
// database file directly regardless. The licence seal uses a separate asymmetric
// keypair (issuer signs, app verifies); it does not depend on this secret.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const HOST = "127.0.0.1";
export const PGLITE_PORT = 5433;
export const POSTGREST_PORT = 3001;
export const DEVICE_SERVER_PORT = 3002;
export const NEXT_PORT = 3100;

// Must be at least 32 characters for PostgREST.
export const JWT_SECRET = "shop-device-local-stack-secret-v1-0123456789abcdef";

const b64u = (buf) => Buffer.from(buf).toString("base64url");

export function signJwt(payload, secret = JWT_SECRET) {
  const header = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64u(JSON.stringify(payload));
  const sig = createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

export function verifyJwt(token, secret = JWT_SECRET) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (payload.exp && Math.floor(Date.now() / 1000) > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

// The "anon key" the app boots with, exactly like a Supabase anon JWT.
export function anonKey() {
  return signJwt({ role: "anon", aud: "authenticated", iss: "shop-device", iat: 1730000000, exp: 4102444800 });
}

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(String(password), salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt:16384:8:1:${salt.toString("base64")}:${hash.toString("base64")}`;
}

export function verifyPassword(password, stored) {
  try {
    const [kind, N, r, p, saltB64, hashB64] = String(stored || "").split(":");
    if (kind !== "scrypt") return false;
    const salt = Buffer.from(saltB64, "base64");
    const expected = Buffer.from(hashB64, "base64");
    const actual = scryptSync(String(password), salt, expected.length, {
      N: Number(N), r: Number(r), p: Number(p),
    });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export const newRefreshToken = () => randomBytes(32).toString("base64url");
