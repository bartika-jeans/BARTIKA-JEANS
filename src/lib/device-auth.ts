import { createHash, timingSafeEqual } from "node:crypto";

// A device presents a token on every sync and bootstrap call. The shared build token in
// the environment is accepted for installs that predate registration; every public
// install registers itself once and gets its own token, stored on that machine only.

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function sameToken(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function deviceTokenValid(
  token: string,
  cloudUrl: string,
  serviceKey: string,
): Promise<boolean> {
  if (!token) return false;
  const shared = process.env.DEVICE_SYNC_TOKEN || "";
  if (shared && sameToken(token, shared)) return true;

  const hash = hashToken(token);
  let res: Response;
  try {
    res = await fetch(
      `${cloudUrl}/rest/v1/device_registrations?token_hash=eq.${hash}&revoked=eq.false&select=id`,
      {
        headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` },
        signal: AbortSignal.timeout(8000),
      },
    );
  } catch {
    return false;
  }
  if (!res.ok) return false;
  const rows = (await res.json().catch(() => [])) as { id?: string }[];
  if (!Array.isArray(rows) || !rows.length || !rows[0].id) return false;

  // Best effort: remember when the device was last seen. A failure here must not block a sale.
  fetch(`${cloudUrl}/rest/v1/device_registrations?id=eq.${rows[0].id}`, {
    method: "PATCH",
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      "content-type": "application/json",
      prefer: "return=minimal",
    },
    body: JSON.stringify({ last_seen_at: new Date().toISOString() }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {});

  return true;
}
