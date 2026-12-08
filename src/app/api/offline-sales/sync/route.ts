import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest } from "@/lib/same-origin";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const payloadSchema = z.object({
  idempotency_key: z.string().uuid(),
  items: z.array(z.object({
    variant_id: z.string().uuid(),
    quantity: z.number().int().positive(),
  })).min(1).max(100),
  payments: z.array(z.object({
    method: z.enum(["cash","instapay","visa"]),
    amount: z.number().finite().positive(),
    reference: z.string().optional(),
  })).min(1).max(2),
  discount_percent: z.number().finite().min(0).max(100),
  coupon_code: z.string().trim().max(40).optional(),
  customer_phone: z.string().trim().optional(),
  customer_name: z.string().trim().max(120).optional(),
  offline_ref: z.string().regex(/^OFF-(?:[A-Z0-9]{1,4}-)?\d+$/).optional(),
  invoice_number: z.number().int().positive().optional(),
});

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "مصدر الطلب غير مسموح" }, { status: 403 });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "انتهت جلسة الدخول. اتصل بالإنترنت وسجل الدخول قبل المزامنة." }, { status: 401 });
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("is_active,role")
    .eq("id", user.id)
    .maybeSingle();
  if (
    profileError ||
    !profile?.is_active ||
    (profile.role !== "admin" && profile.role !== "seller")
  ) {
    return NextResponse.json({ error: "الحساب غير نشط أو لا يملك صلاحية البيع." }, { status: 403 });
  }

  let raw: unknown;
  try { raw = await request.json(); } catch {
    return NextResponse.json({ error: "بيانات المزامنة غير صحيحة" }, { status: 400 });
  }
  const parsed = payloadSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "راجع بيانات الفاتورة المحفوظة دون اتصال" }, { status: 400 });
  }

  const { data, error } = await supabase.rpc("create_sale", {
    p_idempotency_key: parsed.data.idempotency_key,
    p_items: parsed.data.items,
    p_payments: parsed.data.payments,
    p_discount_percent: parsed.data.discount_percent,
    p_coupon_code: parsed.data.coupon_code || undefined,
    p_customer_phone: parsed.data.customer_phone || undefined,
    p_invoice_number: parsed.data.invoice_number,
    // The code this machine reserved its block under, so the number is checked against
    // this device's own block and not just any block in the shop.
    p_device_code: process.env.DEVICE_CODE || undefined,
  });
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 409 });
  }

  // Best effort: never fail a synced sale because of the optional customer name.
  const saleId =
    data && typeof data === "object" && !Array.isArray(data) && typeof data.id === "string" ? data.id : "";
  if (parsed.data.customer_name && saleId) {
    const { error: nameError } = await supabase.rpc("set_sale_customer_name", {
      p_sale_id: saleId,
      p_name: parsed.data.customer_name,
    });
    if (nameError) console.error("set_sale_customer_name failed:", nameError.message);
  }

  // Best effort: remember the provisional number printed offline so the invoice can be found
  // by it. Works only after migration 0048; a missing function must never fail the sale.
  if (parsed.data.offline_ref && saleId) {
    const { error: refError } = await supabase.rpc("set_sale_offline_ref", {
      p_sale_id: saleId,
      p_ref: parsed.data.offline_ref,
    });
    if (refError) console.error("set_sale_offline_ref failed:", refError.message);
  }

  return NextResponse.json({ success: true, sale: data });
}
