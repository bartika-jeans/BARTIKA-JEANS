import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { cloudinaryEnv } from "@/lib/cloudinary-backup";
import { privateDownloadUrl } from "@/lib/cloudinary-private";

/**
 * Streams a customer's deposit receipt to a signed-in admin.
 * The private Cloudinary delivery URL answers 401 for authenticated assets, so the bytes are
 * fetched with a short-lived signed download URL and relayed. Nothing is cached or made public.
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
  if (!stored) return new NextResponse("لا يوجد إيصال لهذا الطلب", { status: 404 });

  if (!stored.startsWith("cld:")) {
    if (/^https:\/\//i.test(stored)) return NextResponse.redirect(stored);
    return new NextResponse("رابط الإيصال غير معروف", { status: 404 });
  }

  const env = cloudinaryEnv();
  if (!env) return new NextResponse("رفع الصور غير مهيأ على السيرفر", { status: 500 });

  const target = privateDownloadUrl(env, stored.slice(4));
  const upstream = await fetch(target, { cache: "no-store", signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!upstream || !upstream.ok || !upstream.body) {
    return new NextResponse("تعذر جلب صورة الإيصال", { status: 502 });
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
