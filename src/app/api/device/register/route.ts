import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { hashToken } from "@/lib/device-auth";

export const dynamic = "force-dynamic";

// First run of a public build: the exe carries no token. It registers this install here
// and receives a token bound to it, which it keeps on that machine. Rate limited per
// address and capped overall so the endpoint cannot be farmed for tokens.

const PER_IP_PER_HOUR = 3;
const MAX_ACTIVE = 20;

export async function POST(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json({ error: "server not configured" }, { status: 500 });
  }

  let body: { install_id?: string; device_name?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }
  const installId = String(body.install_id || "").trim();
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(installId)) {
    return NextResponse.json({ error: "install_id required" }, { status: 400 });
  }
  const deviceName = String(body.device_name || "bartika-device").slice(0, 80);

  const ip =
    (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";

  const rest = (path: string, init?: RequestInit) =>
    fetch(`${url}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        "content-type": "application/json",
        ...(init && init.headers ? (init.headers as Record<string, string>) : {}),
      },
      signal: AbortSignal.timeout(10000),
    });

  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const recent = await rest(
    `device_registrations?issued_ip=eq.${encodeURIComponent(ip)}&created_at=gte.${encodeURIComponent(hourAgo)}&select=id`,
  ).catch(() => null);
  if (!recent || !recent.ok) {
    return NextResponse.json({ error: "registration unavailable" }, { status: 503 });
  }
  const recentRows = (await recent.json().catch(() => [])) as unknown[];
  if (recentRows.length >= PER_IP_PER_HOUR) {
    return NextResponse.json({ error: "too many registrations from this address" }, { status: 429 });
  }

  const active = await rest(`device_registrations?revoked=eq.false&select=id`).catch(() => null);
  const activeRows = active && active.ok ? ((await active.json().catch(() => [])) as unknown[]) : [];
  const existing = activeRows.length
    ? ((await rest(`device_registrations?install_id=eq.${encodeURIComponent(installId)}&select=id,revoked`)
        .then((r) => (r.ok ? r.json() : []))
        .catch(() => [])) as { id?: string; revoked?: boolean }[])
    : [];

  const token = `bkdev_${randomBytes(32).toString("base64url")}`;
  const tokenHash = hashToken(token);

  if (Array.isArray(existing) && existing.length && existing[0].id) {
    // Same install asking again (a reinstall, or a token file lost): rotate in place.
    const patch = await rest(`device_registrations?id=eq.${existing[0].id}`, {
      method: "PATCH",
      headers: { prefer: "return=minimal" },
      body: JSON.stringify({
        token_hash: tokenHash,
        revoked: false,
        issued_ip: ip,
        device_name: deviceName,
      }),
    }).catch(() => null);
    if (!patch || !patch.ok) {
      return NextResponse.json({ error: "registration failed" }, { status: 503 });
    }
    return NextResponse.json({ token, device: deviceName });
  }

  if (activeRows.length >= MAX_ACTIVE) {
    return NextResponse.json({ error: "device limit reached" }, { status: 429 });
  }

  const created = await rest(`device_registrations`, {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({
      install_id: installId,
      device_name: deviceName,
      token_hash: tokenHash,
      issued_ip: ip,
    }),
  }).catch(() => null);
  if (!created || !created.ok) {
    const text = created ? (await created.text().catch(() => "")).slice(0, 200) : "unreachable";
    return NextResponse.json({ error: `registration failed: ${text}` }, { status: 503 });
  }

  return NextResponse.json({ token, device: deviceName });
}
