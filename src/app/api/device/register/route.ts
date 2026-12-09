import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { hashToken } from "@/lib/device-auth";
import { decideRegistration } from "@/lib/device-enrollment";

export const dynamic = "force-dynamic";

// A public build carries no token. It registers this install here and receives a token bound to
// it, which it keeps on that machine. A new install must present the enrollment code the shop
// owner generated in the admin; an install the shop already enrolled only rotates its token, so a
// reinstall or a lost token file never needs the owner again. Rate limited per address and capped
// overall, and every attempt is written down with its outcome.

const PER_IP_PER_HOUR = 3;
const MAX_ACTIVE = 20;

export async function POST(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json({ error: "server not configured" }, { status: 500 });
  }

  let body: { install_id?: string; device_name?: string; enrollment_code?: string };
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
  const enrollmentCode = String(body.enrollment_code || "");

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

  const note = (outcome: string, reason?: string | null) =>
    rest("device_registration_attempts", {
      method: "POST",
      headers: { prefer: "return=minimal" },
      body: JSON.stringify({ install_id: installId, device_name: deviceName, ip, outcome, reason: reason || null }),
    }).catch(() => null);

  const existing = (await rest(
    `device_registrations?install_id=eq.${encodeURIComponent(installId)}&select=id,revoked`,
  )
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => [])) as { id?: string; revoked?: boolean }[];

  const knownInstall = Array.isArray(existing) && existing.length > 0 && Boolean(existing[0].id);

  let activeCodeHashes: string[] = [];
  // Before 0114 is applied the table does not exist yet. Until then a new install registers the
  // way it always did, so shipping this code can never lock a shop out of adding a till; the code
  // requirement starts the moment the table exists.
  let enrollmentTableMissing = false;
  if (!knownInstall) {
    const codes = await rest("device_enrollment_codes?revoked_at=is.null&select=code_hash").catch(() => null);
    if (codes && codes.ok) {
      const rows = (await codes.json().catch(() => [])) as { code_hash?: string }[];
      activeCodeHashes = rows.map((r) => String(r.code_hash || "")).filter(Boolean);
    } else if (codes && (codes.status === 404 || codes.status === 400)) {
      enrollmentTableMissing = true;
    }
  }

  const decision = enrollmentTableMissing
    ? ({ allowed: true, mode: "new" } as const)
    : decideRegistration({ knownInstall, providedCode: enrollmentCode, activeCodeHashes });
  if (!decision.allowed) {
    await note(decision.outcome, decision.message);
    return NextResponse.json({ error: decision.message }, { status: decision.status });
  }

  const token = `bkdev_${randomBytes(32).toString("base64url")}`;
  const tokenHash = hashToken(token);
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();

  if (decision.mode === "rotate") {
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
      await note("refused_unavailable", "rotate failed");
      return NextResponse.json({ error: "registration failed" }, { status: 503 });
    }
    await note("rotated");
    return NextResponse.json({ token, device: deviceName });
  }

  const recent = await rest(
    `device_registrations?issued_ip=eq.${encodeURIComponent(ip)}&created_at=gte.${encodeURIComponent(hourAgo)}&select=id`,
  ).catch(() => null);
  if (!recent || !recent.ok) {
    await note("refused_unavailable", "rate limit lookup failed");
    return NextResponse.json({ error: "registration unavailable" }, { status: 503 });
  }
  const recentRows = (await recent.json().catch(() => [])) as unknown[];
  if (recentRows.length >= PER_IP_PER_HOUR) {
    await note("refused_rate", "too many registrations from this address");
    return NextResponse.json({ error: "too many registrations from this address" }, { status: 429 });
  }

  const active = await rest(`device_registrations?revoked=eq.false&select=id`).catch(() => null);
  const activeRows = active && active.ok ? ((await active.json().catch(() => [])) as unknown[]) : [];
  if (activeRows.length >= MAX_ACTIVE) {
    await note("refused_limit", "device limit reached");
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
    await note("refused_unavailable", text);
    return NextResponse.json({ error: `registration failed: ${text}` }, { status: 503 });
  }

  await note(enrollmentTableMissing ? "issued_no_enrollment_table" : "issued");
  return NextResponse.json({ token, device: deviceName });
}
