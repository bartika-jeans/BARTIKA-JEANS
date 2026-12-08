"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { actionFail, actionOk, dbMessage, type ActionState } from "@/lib/action-result";
import { requireAdmin } from "@/lib/auth";
import { latinDigits } from "@/lib/date-input";

/** A number typed on an Arabic keyboard, or an empty field, without NaN reaching the database. */
function toNumber(value: unknown): number {
  const text = latinDigits(String(value ?? "")).replace(/[^\d.]/g, "");
  const n = Number(text);
  return Number.isFinite(n) ? n : 0;
}

const code = z.string().trim().min(2).max(40);

export async function createCoupon(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  try {
    const raw = String(formData.get("code") || "");
    const parsed = code.safeParse(raw);
    if (!parsed.success) return actionFail("اكتب كود من حرفين على الأقل.");

    const kind = String(formData.get("kind") || "percent");
    if (kind !== "percent" && kind !== "fixed") return actionFail("نوع الخصم غير صحيح.");
    const value = toNumber(formData.get("value"));
    if (value <= 0) return actionFail("قيمة الخصم لازم تكون أكبر من صفر.");
    if (kind === "percent" && value > 100) return actionFail("النسبة لازم تكون ١٠٠ أو أقل.");

    const minTotal = toNumber(formData.get("min_total"));
    const maxUsesRaw = String(formData.get("max_uses") || "").trim();
    const maxUses = maxUsesRaw ? Math.trunc(toNumber(maxUsesRaw)) : null;
    if (maxUses !== null && maxUses <= 0) return actionFail("عدد مرات الاستخدام لازم يكون أكبر من صفر، أو سيبه فاضي.");

    const startsAt = String(formData.get("starts_at") || "").trim() || null;
    const endsAt = String(formData.get("ends_at") || "").trim() || null;
    if (startsAt && endsAt && startsAt > endsAt) return actionFail("تاريخ البداية بعد تاريخ النهاية.");

    // The stored code is the normalized one, so a cashier can type it in any case or spacing.
    const { data: normalized, error: normError } = await supabase.rpc("normalize_coupon_code", { p_code: raw });
    if (normError) return actionFail(dbMessage(normError));
    const stored = String(normalized || "").trim();
    if (stored.length < 2) return actionFail("اكتب كود من حرفين على الأقل.");

    const { error } = await supabase.from("coupons").insert({
      code: stored,
      kind,
      value,
      min_total: minTotal,
      starts_at: startsAt,
      ends_at: endsAt,
      max_uses: maxUses,
      is_active: true,
    });
    if (error) {
      if (error.code === "23505") return actionFail("الكود موجود بالفعل.");
      return actionFail(dbMessage(error));
    }
    revalidatePath("/coupons");
    return { ...actionOk(), message: `تم إنشاء الكود ${stored}.` };
  } catch (error) {
    return actionFail(dbMessage(error as { message?: string }));
  }
}

export async function setCouponActive(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const codeValue = String(formData.get("code") || "").trim();
  const active = String(formData.get("active") || "") === "1";
  if (!codeValue) return actionFail("الكود غير معروف.");
  const { error } = await supabase.from("coupons").update({ is_active: active }).eq("code", codeValue);
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/coupons");
  return { ...actionOk(), message: active ? "تم تفعيل الكود." : "تم إيقاف الكود." };
}
