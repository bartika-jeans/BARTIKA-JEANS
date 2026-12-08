"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { actionFail, actionOk, dbMessage, type ActionState } from "@/lib/action-result";
import { requireAdmin } from "@/lib/auth";
import { latinDigits, parseDayInput } from "@/lib/date-input";
import { depositError, paidTotal, paymentError, type Layaway } from "@/lib/layaway";

const uuid = z.string().uuid();
const METHODS = ["cash", "instapay", "visa"] as const;

/** A number typed on an Arabic keyboard, or an empty field, without NaN reaching the database. */
function toNumber(value: unknown): number {
  const text = latinDigits(String(value ?? "")).replace(/[^\d.]/g, "");
  const n = Number(text);
  return Number.isFinite(n) ? n : 0;
}

type Order = {
  id: string;
  total_amount: number | string;
  deposit_amount: number | string;
  due_date: string;
  status: Layaway["status"];
};

async function loadLayaway(
  supabase: Awaited<ReturnType<typeof requireAdmin>>["supabase"],
  id: string,
): Promise<{ order: Order; paid: number } | null> {
  const [{ data: order, error: orderError }, { data: payments, error: paymentsError }] = await Promise.all([
    supabase
      .from("layaway_orders")
      .select("id,total_amount,deposit_amount,due_date,status")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("layaway_payments").select("amount").eq("layaway_id", id),
  ]);
  if (orderError) throw new Error(orderError.message);
  if (paymentsError) throw new Error(paymentsError.message);
  if (!order) return null;
  return { order: order as Order, paid: paidTotal(payments || []) };
}

/**
 * Opens a layaway: the pieces, the agreed total, the deposit and the date the rest is due.
 * No invoice and no stock movement yet — those happen when the pieces are handed over.
 */
export async function addLayaway(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase, user } = await requireAdmin();

  const customerId = String(formData.get("customer_id") || "");
  if (!uuid.safeParse(customerId).success) return actionFail("اختر العميل من القائمة.");

  const dueDate = parseDayInput(String(formData.get("due_date") || ""));
  if (!dueDate) return actionFail("اكتب تاريخ استحقاق الباقي.");

  const rows: { barcode: string; quantity: number }[] = [];
  for (let i = 1; i <= 5; i += 1) {
    const barcode = latinDigits(String(formData.get(`barcode_${i}`) || "")).trim();
    if (!barcode) continue;
    const quantity = Math.trunc(toNumber(formData.get(`qty_${i}`) || "1"));
    if (!(quantity > 0)) return actionFail("الكمية لازم تكون رقم أكبر من صفر.");
    const same = rows.find((row) => row.barcode === barcode);
    if (same) same.quantity += quantity;
    else rows.push({ barcode, quantity });
  }
  if (!rows.length) return actionFail("أضف قطعة واحدة على الأقل بالباركود.");

  const { data: variants, error: variantsError } = await supabase
    .from("product_variants")
    .select("id,barcode,products(name,sale_price)")
    .in("barcode", rows.map((row) => row.barcode));
  if (variantsError) return actionFail(dbMessage(variantsError));

  const byBarcode = new Map<string, { id: string; price: number }>();
  for (const variant of variants || []) {
    const product = variant.products as unknown as { name?: string; sale_price?: number | string } | null;
    byBarcode.set(String(variant.barcode), { id: String(variant.id), price: Number(product?.sale_price || 0) });
  }

  const missing = rows.filter((row) => !byBarcode.has(row.barcode)).map((row) => row.barcode);
  if (missing.length) return actionFail("مفيش قطعة بالباركود: " + missing.join("، "));

  const items = rows.map((row) => {
    const variant = byBarcode.get(row.barcode)!;
    return { variant_id: variant.id, quantity: row.quantity, unit_price: variant.price };
  });
  const total = Math.round(items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0) * 100) / 100;

  const deposit = toNumber(formData.get("deposit"));
  const depositProblem = depositError(total, deposit);
  if (depositProblem) return actionFail(depositProblem);

  const notes = String(formData.get("notes") || "").trim().slice(0, 500);

  const { data: order, error: orderError } = await supabase
    .from("layaway_orders")
    .insert({
      customer_id: customerId,
      total_amount: total,
      deposit_amount: deposit,
      due_date: dueDate,
      notes: notes || null,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (orderError || !order) return actionFail(dbMessage(orderError, "تعذر حفظ طلب التقسيط."));

  const { error: itemsError } = await supabase
    .from("layaway_items")
    .insert(items.map((item) => ({ ...item, layaway_id: order.id })));
  if (itemsError) return actionFail(dbMessage(itemsError));

  if (deposit > 0) {
    const { error: depositErrorRow } = await supabase.from("layaway_payments").insert({
      layaway_id: order.id,
      amount: deposit,
      method: "cash",
      created_by: user.id,
    });
    if (depositErrorRow) return actionFail(dbMessage(depositErrorRow));
  }

  revalidatePath("/layaway");
  redirect(`/layaway/${order.id}`);
}

/** Records one payment against an open layaway. The database guard is the final word. */
export async function addLayawayPayment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase, user } = await requireAdmin();

  const layawayId = String(formData.get("layaway_id") || "");
  if (!uuid.safeParse(layawayId).success) return actionFail("طلب غير صحيح.");

  const amount = toNumber(formData.get("amount"));
  const method = String(formData.get("method") || "cash");
  if (!METHODS.includes(method as (typeof METHODS)[number])) return actionFail("اختر طريقة الدفع.");
  const reference = String(formData.get("reference") || "").trim().slice(0, 120);

  const loaded = await loadLayaway(supabase, layawayId);
  if (!loaded) return actionFail("الطلب غير موجود.");

  const problem = paymentError(
    {
      total: Number(loaded.order.total_amount),
      paid: loaded.paid,
      deposit: Number(loaded.order.deposit_amount),
      dueDate: loaded.order.due_date,
      status: loaded.order.status,
    },
    amount,
  );
  if (problem) return actionFail(problem);

  const { error } = await supabase.from("layaway_payments").insert({
    layaway_id: layawayId,
    amount,
    method: method as (typeof METHODS)[number],
    reference: reference || null,
    created_by: user.id,
  });
  if (error) return actionFail(dbMessage(error));

  revalidatePath("/layaway");
  revalidatePath(`/layaway/${layawayId}`);
  return { ...actionOk(), message: "تم تسجيل الدفعة." };
}
