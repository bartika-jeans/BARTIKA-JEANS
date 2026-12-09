import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { cloudinaryEnv } from "@/lib/cloudinary-backup";
import { privateDownloadUrl } from "@/lib/cloudinary-private";
import { proofMessage, proofSource } from "@/lib/proof-source";
import { readCachedProof, saveProof } from "@/lib/proof-cache";

export const dynamic = "force-dynamic";

/**
 * Streams a customer's deposit receipt to a signed-in admin.
 *
 * Order of reading, cheapest first:
 *  1. the copy kept on this machine (works with no connection at all, and prints offline)
 *  2. Cloudinary directly, where this server has the credentials (the website)
 *  3. the shop's own server with the device token (the packaged app, which has no credentials)
 * Anything that fails says why in Arabic instead of showing a broken box.
 */
export async function GET(request: Request) {
  const { user, profile, supabase } = await getSessionContext();
  if (!user || !profile || !profile.is_active) {
    return new NextResponse("غير مصرح", { status: 401 });
  }
  if (profile.role !== "admin" && profile.role !== "manager") {
    return new NextResponse("غير مصرح", { status: 403 });
  }

  const orderId = new URL(request.url).searchParams.get("order") || "";
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) {
    return new NextResponse("رقم الطلب غير صحيح", { status: 400 });
  }

  const { data: order } = await supabase
    .from("online_orders")
    .select("deposit_proof_url")
    .eq("id", orderId)
    .maybeSingle();

  const stored = order?.deposit_proof_url || "";
  if (!stored) return new NextResponse(proofMessage("missing"), { status: 404 });

  if (!stored.startsWith("cld:")) {
    if (/^https:\/\//i.test(stored)) return NextResponse.redirect(stored);
    return new NextResponse(proofMessage("missing"), { status: 404 });
  }

  // 1. The local copy. Only used when it belongs to this exact server object.
  const cached = readCachedProof(orderId, stored);
  if (cached) {
    return new NextResponse(new Uint8Array(cached), {
      status: 200,
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" },
    });
  }

  const env = cloudinaryEnv();
  const source = proofSource({
    cloudinaryConfigured: Boolean(env),
    deviceToken: process.env.BARTIKA_DEVICE_TOKEN,
    cloudUrl: process.env.BARTIKA_CLOUD_URL,
  });

  const keep = (bytes: Buffer) => {
    saveProof(orderId, stored, bytes);
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" },
    });
  };

  // 2. The packaged app: ask the shop's own server with the device token, then keep the bytes.
  if (source === "device") {
    const cloud = String(process.env.BARTIKA_CLOUD_URL).replace(/\/+$/, "");
    const upstream = await fetch(`${cloud}/api/device/deposit-proof?order=${orderId}`, {
      headers: { "x-device-token": String(process.env.BARTIKA_DEVICE_TOKEN) },
      cache: "no-store",
      signal: AbortSignal.timeout(25000),
    }).catch(() => null);
    if (!upstream) return new NextResponse(proofMessage("offline"), { status: 503 });
    if (upstream.status === 404) return new NextResponse(proofMessage("missing"), { status: 404 });
    if (upstream.status === 401) return new NextResponse(proofMessage("unauthorized"), { status: 401 });
    if (!upstream.ok) {
      const said = (await upstream.text().catch(() => "")).trim();
      return new NextResponse(said || proofMessage("offline"), { status: 502 });
    }
    return keep(Buffer.from(await upstream.arrayBuffer()));
  }

  if (source === "none" || !env) {
    return new NextResponse(proofMessage("offline"), { status: 503 });
  }

  // 3. The website: read Cloudinary with the credentials this server holds.
  const upstream = await fetch(privateDownloadUrl(env, stored.slice(4)), {
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!upstream || !upstream.ok) {
    return new NextResponse(proofMessage("offline"), { status: 502 });
  }
  return keep(Buffer.from(await upstream.arrayBuffer()));
}
