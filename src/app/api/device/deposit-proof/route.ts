import { NextRequest, NextResponse } from "next/server";
import { deviceTokenValid } from "@/lib/device-auth";
import { cloudinaryEnv } from "@/lib/cloudinary-backup";
import { privateDownloadUrl } from "@/lib/cloudinary-private";

export const dynamic = "force-dynamic";

/**
 * Streams a deposit proof to the counter app.
 *
 * The app cannot hold Cloudinary credentials, so it asks here with the device token it already
 * uses for bootstrap and sync. The credentials stay on the server. Answers are plain sentences
 * with a status code, so the app can say what is wrong instead of showing an empty box.
 */
export async function GET(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return new NextResponse("الخدمة مش متظبطة على السيرفر", { status: 500 });
  }

  const sent = request.headers.get("x-device-token") || "";
  if (!(await deviceTokenValid(sent, url, serviceKey))) {
    return new NextResponse("الجهاز مش مسجّل عند المتجر", { status: 401 });
  }

  const orderId = new URL(request.url).searchParams.get("order") || "";
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) {
    return new NextResponse("رقم الطلب غير صحيح", { status: 400 });
  }

  const res = await fetch(
    `${url}/rest/v1/online_orders?id=eq.${orderId}&select=deposit_proof_url&limit=1`,
    { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }, cache: "no-store" },
  ).catch(() => null);
  if (!res || !res.ok) return new NextResponse("تعذر قراءة الطلب من السيرفر", { status: 502 });
  const rows = (await res.json().catch(() => [])) as { deposit_proof_url?: string }[];
  const stored = rows[0]?.deposit_proof_url || "";
  if (!stored) return new NextResponse("مفيش صورة إيصال محفوظة للطلب ده", { status: 404 });
  if (!stored.startsWith("cld:")) {
    return new NextResponse("رابط الإيصال غير معروف", { status: 404 });
  }

  const env = cloudinaryEnv();
  if (!env) return new NextResponse("الخدمة مش متظبطة على السيرفر", { status: 500 });

  const upstream = await fetch(privateDownloadUrl(env, stored.slice(4)), {
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  }).catch(() => null);
  if (!upstream || !upstream.ok || !upstream.body) {
    return new NextResponse("تعذر جلب صورة الإيصال من التخزين", { status: 502 });
  }
  return new NextResponse(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": upstream.headers.get("content-type") || "image/jpeg",
      "Cache-Control": "private, no-store",
      "Content-Disposition": "inline",
    },
  });
}
