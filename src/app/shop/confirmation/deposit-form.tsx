"use client";

import { money } from "@/lib/money";

import { useState, useTransition } from "react";
import { signDepositProofUpload, submitOnlineOrderDeposit } from "@/app/actions";
import { initialActionState } from "@/lib/action-result";

const ALLOWED = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 3 * 1024 * 1024;

export function DepositForm({
  idempotencyKey,
  orderNumber,
  deposit,
  total,
}: {
  idempotencyKey: string;
  orderNumber: string;
  deposit: number;
  total: number;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  function submit(formData: FormData) {
    const declared = Number(String(formData.get("deposit_declared") || "").trim());
    if (!Number.isFinite(declared) || declared <= 0) {
      setError("اكتب المبلغ اللي هتحوله");
      return;
    }
    if (total > 0 && declared > total) {
      setError(`أقصى مبلغ هو إجمالي الطلب ${money(total)}`);
      return;
    }
    const file = formData.get("deposit_proof");
    const receipt = file instanceof File && file.size > 0 ? file : null;

    if (receipt) {
      if (!ALLOWED.includes(receipt.type)) {
        setError("الإيصال لازم يكون صورة JPG أو PNG أو WEBP");
        return;
      }
      if (receipt.size > MAX_BYTES) {
        setError("حجم الصورة أكبر من 3 ميجابايت. صوّرها تاني بجودة أقل، أو ابعت رقم التحويل بس.");
        return;
      }
    }

    setError("");
    setNote("");
    startTransition(async () => {
      // The receipt upload and the order update fail for different reasons, so they are reported
      // separately: a photo problem never hides a problem with the order itself.
      if (receipt) {
        setNote("جاري رفع صورة الإيصال…");
        try {
          const ext = receipt.type === "image/png" ? "png" : receipt.type === "image/webp" ? "webp" : "jpg";
          const signed = await signDepositProofUpload(idempotencyKey, ext);
          if (!signed.ok) {
            setNote("");
            setError(signed.message);
            return;
          }
          const body = new FormData();
          for (const [key, value] of Object.entries(signed.params)) body.append(key, value);
          body.append("api_key", signed.apiKey);
          body.append("signature", signed.signature);
          body.append("file", receipt);
          const res = await fetch(`https://api.cloudinary.com/v1_1/${signed.cloudName}/raw/upload`, {
            method: "POST",
            body,
          });
          const out = (await res.json()) as { public_id?: string };
          if (!res.ok || !out.public_id) throw new Error("upload failed");
          formData.set("deposit_proof_id", out.public_id);
        } catch {
          setNote("");
          setError("الصورة مرفعتش. جرّب تاني، أو ابعت رقم التحويل من غير صورة.");
          return;
        }
      }
      setNote("جاري الإرسال…");
      try {
        const result = await submitOnlineOrderDeposit(initialActionState, formData);
        if (!result.ok) {
          setNote("");
          setError(result.message || "البيانات مابعتتش. حدّث الصفحة وحاول تاني.");
        }
      } catch (error) {
        setNote("");
        const message = error instanceof Error ? error.message : "";
        setError(
          /Server Action|Failed to find|Load failed|Failed to fetch|Unexpected end of JSON/i.test(message)
            ? "الصفحة قديمة بعد تحديث الموقع. حدّث الصفحة وابعت البيانات تاني، والطلب نفسه سليم."
            : message && message.length < 200
              ? message
              : "البيانات مابعتتش. حدّث الصفحة وحاول تاني.",
        );
      }
    });
  }

  return (
    <form action={submit} className="mt-3 space-y-3">
      <input type="hidden" name="idempotency_key" value={idempotencyKey} />
      <input type="hidden" name="order_number" value={orderNumber} />
      <label className="block text-xs font-bold">
        المبلغ اللي هتحوله
        <input
          className="field mt-1"
          name="deposit_declared"
          type="number"
          inputMode="decimal"
          min={1}
          max={total || undefined}
          step="0.01"
          dir="ltr"
          defaultValue={deposit ? deposit.toFixed(2) : ""}
          required
        />
        <span className="muted mt-1 block text-[11px] font-normal leading-5">
          العربون المقترح {money(deposit)} (يمكنك تحويل أي مبلغ حتى {money(total)}).
        </span>
      </label>
      <label className="block text-xs font-bold">
        الرقم اللي حولت منه
        <input
          className="field mt-1"
          name="deposit_reference"
          maxLength={120}
          dir="ltr"
          placeholder="مثال: 01000000000"
        />
        <span className="muted mt-1 block text-[11px] font-normal leading-5">
          رقم الموبايل أو حساب InstaPay اللي بعت منه التحويل.
        </span>
      </label>
      <label className="block text-xs font-bold">
        صورة الإيصال (اختياري، حتى 3 ميجابايت)
        <input className="field mt-1" name="deposit_proof" type="file" accept="image/jpeg,image/png,image/webp" />
      </label>
      {error ? (
        <p className="rounded-xl bg-red-50 p-3 text-xs font-bold text-red-700" role="alert">
          {error}
        </p>
      ) : null}
      {note && !error ? (
        <p className="rounded-xl bg-emerald-50 p-3 text-xs font-bold text-emerald-900">{note}</p>
      ) : null}
      <button type="submit" disabled={pending} className="btn btn-primary w-full disabled:opacity-60">
        {pending ? "جاري الإرسال…" : "إرسال بيانات العربون"}
      </button>
      <p className="muted text-[11px] leading-5">
        الصورة تُحفظ بشكل خاص ولا تظهر لأي زائر؛ يراها المتجر فقط لمراجعة التحويل.
      </p>
    </form>
  );
}
