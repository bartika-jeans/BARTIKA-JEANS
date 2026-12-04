import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { decideCustomerWrite } from "@/lib/offline-writes";

export const dynamic = "force-dynamic";

const customerSchema = z.object({
  id: z.string().min(1).max(80),
  kind: z.literal("customer"),
  payload: z.object({
    name: z.string().trim().min(2).max(160),
    phone: z.string().trim().max(30),
  }),
});

const stockSchema = z.object({
  id: z.string().min(1).max(80),
  kind: z.literal("stock"),
  payload: z.object({
    variant_id: z.string().uuid(),
    label: z.string().trim().max(120).optional(),
    delta: z.number().int().refine((value) => value !== 0, "التعديل لازم يكون رقمًا غير صفر").refine((value) => Math.abs(value) <= 100000, "التعديل كبير جدًا"),
    reason: z.string().trim().max(200).optional(),
    expected_quantity: z.number().int().min(0).max(1000000),
  }),
});

const productSchema = z.object({
  id: z.string().min(1).max(80),
  kind: z.literal("product"),
  payload: z.object({
    name: z.string().trim().min(2).max(160),
    sku: z.string().trim().min(2).max(60),
    category: z.string().trim().max(60).optional(),
    cost_price: z.number().finite().min(0).max(10000000),
    sale_price: z.number().finite().positive().max(10000000),
    size: z.string().trim().max(40).optional(),
    color: z.string().trim().max(60).optional(),
    barcode: z.string().trim().max(64).optional(),
    quantity: z.number().int().min(0).max(1000000),
  }),
});

const productUpdateSchema = z.object({
  id: z.string().min(1).max(80),
  kind: z.literal("product_update"),
  payload: z.object({
    product_id: z.string().uuid(),
    label: z.string().trim().max(120).optional(),
    name: z.string().trim().min(2).max(160),
    sale_price: z.number().finite().positive().max(10000000),
    expected_sale_price: z.number().finite().min(0).max(10000000),
  }),
});

const bodySchema = z.discriminatedUnion("kind", [customerSchema, stockSchema, productSchema, productUpdateSchema]);

/**
 * Applies one customer change made on a device without internet.
 * Never overwrites a real name: an existing customer with the same phone and a different,
 * real name comes back as a conflict for a person to settle, and nothing is written.
 */
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== request.nextUrl.origin) {
    return NextResponse.json({ error: "مصدر الطلب غير مسموح" }, { status: 403 });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "انتهت جلسة الدخول. سجل الدخول قبل المزامنة." }, { status: 401 });
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("is_active,role")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError || !profile?.is_active || (profile.role !== "admin" && profile.role !== "seller")) {
    return NextResponse.json({ error: "الحساب غير نشط أو لا يملك صلاحية." }, { status: 403 });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "بيانات غير صحيحة" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "راجع البيانات المحفوظة دون اتصال" }, { status: 400 });
  }

  if (parsed.data.kind === "stock") {
    const stock = parsed.data.payload;
    // The key is the device operation id, so a retried request can never apply twice.
    const { data, error } = await supabase.rpc("apply_stock_adjustment", {
      p_key: parsed.data.id,
      p_variant_id: stock.variant_id,
      p_delta: stock.delta,
      p_reason: stock.reason || "تعديل مخزون دون اتصال",
      p_expected_quantity: stock.expected_quantity,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 409 });
    const result = (data || {}) as { status?: string; quantity?: number; current_quantity?: number };
    return NextResponse.json({ ...result, kind: "stock" });
  }

  if (parsed.data.kind === "product") {
    const item = parsed.data.payload;
    const { data, error } = await supabase.rpc("apply_offline_product", {
      p_key: parsed.data.id,
      p_name: item.name,
      p_sku: item.sku,
      p_category: item.category || "جينز",
      p_cost_price: item.cost_price,
      p_sale_price: item.sale_price,
      p_size: item.size || null,
      p_color: item.color || null,
      p_barcode: item.barcode || null,
      p_quantity: item.quantity,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 409 });
    return NextResponse.json({ ...(data as object), kind: "product" });
  }

  if (parsed.data.kind === "product_update") {
    const item = parsed.data.payload;
    const { data, error } = await supabase.rpc("apply_offline_product_update", {
      p_key: parsed.data.id,
      p_product_id: item.product_id,
      p_name: item.name,
      p_sale_price: item.sale_price,
      p_expected_sale_price: item.expected_sale_price,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 409 });
    return NextResponse.json({ ...(data as object), kind: "product_update" });
  }

  const wanted = parsed.data.payload;
  if (wanted.phone) {
    const { data: existing, error: findError } = await supabase
      .from("customers")
      .select("id,name")
      .eq("phone", wanted.phone)
      .maybeSingle();
    if (findError) return NextResponse.json({ error: findError.message }, { status: 500 });

    const decision = decideCustomerWrite(wanted, existing ? { id: existing.id, name: existing.name } : null);
    if (decision.action === "conflict") {
      return NextResponse.json({
        status: "conflict",
        error: `العميل موجود بالفعل باسم "${decision.existing_name}" على السيرفر. لم يتم تغيير أي بيانات.`,
      });
    }
    if (decision.action === "update_name") {
      const { error: updateError } = await supabase
        .from("customers")
        .update({ name: wanted.name })
        .eq("id", decision.customer_id);
      if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 });
      return NextResponse.json({ status: "synced", customer_id: decision.customer_id, action: "update_name" });
    }
  }

  const { data: inserted, error: insertError } = await supabase
    .from("customers")
    .insert({ name: wanted.name, phone: wanted.phone || null })
    .select("id")
    .single();
  if (insertError) return NextResponse.json({ error: insertError.message }, { status: 409 });

  return NextResponse.json({ status: "synced", customer_id: inserted?.id, action: "insert" });
}
