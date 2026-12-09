import { NextResponse } from "next/server";
import { hasCachedProof, saveProof } from "@/lib/proof-cache";

export const dynamic = "force-dynamic";

/**
 * Fills the local proof cache without anyone opening the receipt.
 *
 * The counter app calls this on loopback with the list of recent orders that carry a proof
 * (it reads its own database; this route only fetches and stores). Proofs already on disk are
 * skipped, so the sweep is cheap. A receipt he never opened is there when he needs it offline.
 */
export async function POST(request: Request) {
  const code = process.env.DEVICE_CODE || "";
  if (!code || request.headers.get("x-local-sweep") !== code) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!process.env.BARTIKA_DEVICE_TOKEN || !process.env.BARTIKA_CLOUD_URL) {
    return NextResponse.json({ ok: true, cached: 0, skipped: "no cloud token" });
  }

  let body: { orders?: { id?: string; proof?: string }[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 });
  }

  const cloud = String(process.env.BARTIKA_CLOUD_URL).replace(/\/+$/, "");
  let cached = 0;
  let failed = 0;
  const orders = (body.orders || []).slice(0, 200);
  for (const order of orders) {
    const id = String(order.id || "");
    const proof = String(order.proof || "");
    if (!/^[0-9a-f-]{36}$/i.test(id) || !proof.startsWith("cld:")) continue;
    if (hasCachedProof(id, proof)) continue;
    const upstream = await fetch(`${cloud}/api/device/deposit-proof?order=${id}`, {
      headers: { "x-device-token": String(process.env.BARTIKA_DEVICE_TOKEN) },
      cache: "no-store",
      signal: AbortSignal.timeout(25000),
    }).catch(() => null);
    if (!upstream || !upstream.ok) {
      failed += 1;
      continue;
    }
    if (saveProof(id, proof, Buffer.from(await upstream.arrayBuffer()))) cached += 1;
  }
  return NextResponse.json({ ok: true, cached, failed, total: orders.length });
}
