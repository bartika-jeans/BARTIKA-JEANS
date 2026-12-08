"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { actionFail, actionOk, dbMessage, type ActionState } from "@/lib/action-result";
import { requireAdmin } from "@/lib/auth";
import { arabicDigits, latinDigits, parseDayInput } from "@/lib/date-input";
import { paidTotal, paymentError, type Layaway } from "@/lib/layaway";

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
  const { supabase } = await requireAdmin();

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
    .select("id,barcode")
    .in("barcode", rows.map((row) => row.barcode));
  if (variantsError) return actionFail(dbMessage(variantsError));

  const byBarcode = new Map<string, string>();
  for (const variant of variants || []) byBarcode.set(String(variant.barcode), String(variant.id));

  const missing = rows.filter((row) => !byBarcode.has(row.barcode)).map((row) => row.barcode);
  if (missing.length) return actionFail("مفيش قطعة بالباركود: " + missing.join("، "));

  // The database prices the pieces from the shelf, holds the stock and stamps the deposit with the
  // open shift, all in one transaction. A failure halfway cannot leave a promise with no hold.
  const { data, error } = await supabase.rpc("create_layaway", {
    p_customer_id: customerId,
    p_due_date: dueDate,
    p_notes: String(formData.get("notes") || "").trim() || undefined,
    p_items: rows.map((row) => ({ variant_id: byBarcode.get(row.barcode)!, quantity: row.quantity })),
    p_deposit: toNumber(formData.get("deposit")),
  });
  if (error) return actionFail(dbMessage(error));

  const created = data as { id?: string } | null;
  revalidatePath("/layaway");
  if (created?.id) redirect(`/layaway/${created.id}`);
  return actionOk();
}

/** Records one payment against an open layaway. The database guard is the final word. */
export async function addLayawayPayment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();

  const layawayId = String(formData.get("layaway_id") || "");
  if (!uuid.safeParse(layawayId).success) return actionFail("طلب غير صحيح.");

  const amount = toNumber(formData.get("amount"));
  const method = String(formData.get("method") || "cash");
  if (!METHODS.includes(method as (typeof METHODS)[number])) return actionFail("اختر طريقة الدفع.");

  // The screen refuses early with the same words; the database guard is still the last word, and it
  // is the function that records which shift took the money.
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

  const { error } = await supabase.rpc("add_layaway_payment", {
    p_layaway_id: layawayId,
    p_amount: amount,
    p_method: method as (typeof METHODS)[number],
    p_reference: String(formData.get("reference") || "").trim() || undefined,
  });
  if (error) return actionFail(dbMessage(error));

  revalidatePath("/layaway");
  revalidatePath(`/layaway/${layawayId}`);
  return { ...actionOk(), message: "تم تسجيل الدفعة." };
}

/** Hands a paid-off layaway over: a real sale, its invoice and its stock movement, once. */
export async function completeLayaway(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const layawayId = String(formData.get("layaway_id") || "");
  if (!uuid.safeParse(layawayId).success) return actionFail("طلب غير صحيح.");

  const { data, error } = await supabase.rpc("complete_layaway", { p_layaway_id: layawayId });
  if (error) return actionFail(dbMessage(error));

  const result = data as { invoice_number?: string | number } | null;
  revalidatePath("/layaway");
  revalidatePath(`/layaway/${layawayId}`);
  revalidatePath("/invoices");
  revalidatePath("/inventory");
  return {
    ...actionOk(),
    message: result?.invoice_number
      ? `تم التسليم وإنشاء الفاتورة رقم ${arabicDigits(String(result.invoice_number))}.`
      : "تم التسليم وإنشاء الفاتورة.",
  };
}

/** Cancels an open layaway and puts its pieces back on the shelf. */
export async function cancelLayaway(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const layawayId = String(formData.get("layaway_id") || "");
  if (!uuid.safeParse(layawayId).success) return actionFail("طلب غير صحيح.");

  const { error } = await supabase.rpc("cancel_layaway", {
    p_layaway_id: layawayId,
    p_reason: String(formData.get("reason") || "").trim() || undefined,
  });
  if (error) return actionFail(dbMessage(error));

  revalidatePath("/layaway");
  revalidatePath(`/layaway/${layawayId}`);
  revalidatePath("/inventory");
  return { ...actionOk(), message: "تم إلغاء الطلب ورجوع القطع للمخزون." };
}
