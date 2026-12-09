import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { generateEnrollmentCode, enrollmentCodeHash } from "@/lib/device-enrollment";

export const dynamic = "force-dynamic";

// The enrollment code a new till must present once. Generated here, shown once, stored as a hash.
// Rotating revokes the previous code at once, so a leaked code stops working the moment the owner
// presses the button. Devices already enrolled are untouched: they rotate their own token.

async function serviceRest(path: string, init?: RequestInit) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      ...(init && init.headers ? (init.headers as Record<string, string>) : {}),
    },
    signal: AbortSignal.timeout(10000),
  });
}

export async function GET() {
  const { user } = await requireAdmin();
  const codes = await serviceRest("device_enrollment_codes?revoked_at=is.null&select=created_at&order=created_at.desc&limit=1");
  const attempts = await serviceRest("device_registration_attempts?select=at,install_id,device_name,ip,outcome,reason&order=at.desc&limit=20");
  if (!codes || !attempts) {
    return NextResponse.json({ error: "إعدادات الخادم غير مكتملة" }, { status: 503 });
  }
  const activeRows = codes.ok ? ((await codes.json().catch(() => [])) as { created_at?: string }[]) : [];
  const attemptRows = attempts.ok ? ((await attempts.json().catch(() => [])) as Record<string, unknown>[]) : [];
  return NextResponse.json({
    active_since: activeRows[0]?.created_at ?? null,
    attempts: attemptRows,
    generated_by: user?.email ?? null,
  });
}

export async function POST() {
  const { user } = await requireAdmin();
  const code = generateEnrollmentCode();
  const revoke = await serviceRest("device_enrollment_codes?revoked_at=is.null", {
    method: "PATCH",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({ revoked_at: new Date().toISOString() }),
  });
  if (!revoke || !revoke.ok) {
    return NextResponse.json({ error: "تعذر إصدار كود جديد" }, { status: 503 });
  }
  const created = await serviceRest("device_enrollment_codes", {
    method: "POST",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({ code_hash: enrollmentCodeHash(code), label: "admin", created_by: user?.id ?? null }),
  });
  if (!created || !created.ok) {
    return NextResponse.json({ error: "تعذر إصدار كود جديد" }, { status: 503 });
  }
  // Shown once. It is not stored anywhere in readable form.
  return NextResponse.json({ code });
}
