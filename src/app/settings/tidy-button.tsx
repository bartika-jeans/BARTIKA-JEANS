"use client";

import { useState } from "react";

type Plan = { plannedCount: number; plannedBytes: number; names: string[] };
type Result = { ok?: boolean; error?: string; removed?: string[]; failed?: { name: string; error: string }[]; bytesBefore?: number; bytesAfter?: number };

const mb = (bytes: number) => `${(bytes / 1048576).toFixed(0)} ميجا`;

/**
 * Deletes the superseded installers the owner approved, and nothing else. Two steps on purpose:
 * the first press reads the plan from the server and shows exactly what would go, the second
 * confirms. Deletion cannot be undone, so it never happens on one stray click.
 */
export function TidyStorageButton() {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function preview() {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/admin/storage/tidy");
      const out = (await res.json()) as { planned?: { bucket: string; name: string; bytes: number }[]; error?: string };
      if (!res.ok || out.error) throw new Error(out.error || "تعذر قراءة القائمة");
      const planned = out.planned || [];
      setPlan({
        plannedCount: planned.length,
        plannedBytes: planned.reduce((sum, f) => sum + f.bytes, 0),
        names: planned.map((f) => `${f.bucket}/${f.name}`),
      });
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "تعذر قراءة القائمة");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/admin/storage/tidy", { method: "POST" });
      const out = (await res.json()) as Result;
      if (out.error) throw new Error(out.error);
      const failed = out.failed || [];
      setMsg(
        `تم حذف ${(out.removed || []).length} ملف. المساحة قبل: ${mb(out.bytesBefore || 0)}، بعد: ${mb(out.bytesAfter || 0)}.` +
          (failed.length ? ` فشل ${failed.length}: ${failed.map((f) => f.name).join(", ")}` : ""),
      );
      setPlan(null);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "فشل الحذف");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-[var(--bartika-line)] p-3">
      <p className="text-sm font-bold">تنظيف نسخ التسطيب القديمة</p>
      <p className="muted mt-1 text-xs leading-6">
        يحذف نسخ الويندوز القديمة ١.٩.٧ و١.٩.٨ و١.٩.٩ و١.٩.١٠ والنسخة المكررة من SHOP-DEVICE فقط. لا يمس أي بيانات عملاء ولا
        النسخ الاحتياطية ولا مفاتيح التوقيع. الحذف نهائي.
      </p>
      {plan ? (
        <div className="mt-2">
          <p className="text-sm font-bold">
            سيُحذف {plan.plannedCount} ملف ({mb(plan.plannedBytes)}).
          </p>
          <p className="muted mt-1 break-all text-xs">{plan.names.join(" · ")}</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className="btn border text-sm text-red-700" onClick={remove} disabled={busy}>
              {busy ? "جاري الحذف..." : "تأكيد الحذف"}
            </button>
            <button type="button" className="btn border text-sm" onClick={() => setPlan(null)} disabled={busy}>
              إلغاء
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn border mt-2 text-sm" onClick={preview} disabled={busy}>
          {busy ? "جاري القراءة..." : "اعرض القائمة قبل الحذف"}
        </button>
      )}
      {msg ? <p className="mt-2 text-sm leading-6">{msg}</p> : null}
    </div>
  );
}
