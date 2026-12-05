import { NextRequest, NextResponse } from "next/server";
import { deviceTokenValid } from "@/lib/device-auth";

export const dynamic = "force-dynamic";

// The laptop calls this the first time an account signs in on it (and after a password
// change on the website): it asks the cloud whether email and password are right. The
// laptop then keeps its own hash, so every later sign-in works with no network.
// Needs a registered device token; the cloud's own sign-in limits still apply.
export async function POST(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !serviceKey || !anon) return NextResponse.json({ error: "server not configured" }, { status: 500 });
  const sent = request.headers.get("x-device-token") || "";
  if (!(await deviceTokenValid(sent, url, serviceKey))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let body: { email?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }
  const email = String(body.email || "").trim();
  const password = String(body.password || "");
  if (!email || !password) return NextResponse.json({ ok: false }, { status: 400 });
  let res: Response;
  try {
    res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: anon, "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return NextResponse.json({ error: "cloud unreachable" }, { status: 502 });
  }
  if (!res.ok) return NextResponse.json({ ok: false }, { status: 401 });
  const j = (await res.json().catch(() => ({}))) as { user?: { id?: string } };
  return NextResponse.json({ ok: true, id: j.user?.id || null });
}
