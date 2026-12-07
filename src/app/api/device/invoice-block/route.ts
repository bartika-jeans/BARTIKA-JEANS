import { NextRequest, NextResponse } from "next/server";
import { deviceTokenValid } from "@/lib/device-auth";

export const dynamic = "force-dynamic";

// A device asks the cloud for its next block of invoice numbers. Authenticated by the device's
// own token, and the numbers come from the shop-wide sequence, so two tills cannot overlap.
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
  const size = Math.min(1000, Math.max(1, Number(body.size) || 500));

  const res = await fetch(`${url}/rest/v1/rpc/reserve_invoice_block_for_device`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ p_device_code: code, p_size: size }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    return NextResponse.json({ error: (await res.text()).slice(0, 300) }, { status: 502 });
  }
  return NextResponse.json(await res.json());
}
