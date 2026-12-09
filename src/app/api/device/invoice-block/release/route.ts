import { NextRequest, NextResponse } from "next/server";
import { deviceTokenValid } from "@/lib/device-auth";

export const dynamic = "force-dynamic";

// The till hands back the numbers it did not print, so the next device starts near the frontier.
export async function POST(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json({ error: "server not configured for device blocks" }, { status: 500 });
  }
  const token = request.headers.get("x-device-token") || "";
  if (!(await deviceTokenValid(token, url, serviceKey))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => ({}));
  const code = String(body.device_code || "").trim().slice(0, 20);
  if (!code) return NextResponse.json({ error: "device_code required" }, { status: 400 });
  const nextNo = Number(body.next_no) || null;

  const res = await fetch(`${url}/rest/v1/rpc/release_invoice_block_for_device`, {
    method: "POST",
    headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, "content-type": "application/json" },
    body: JSON.stringify({ p_device_code: code, p_next_no: nextNo }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) return NextResponse.json({ error: (await res.text()).slice(0, 300) }, { status: 502 });
  return NextResponse.json(await res.json());
}
