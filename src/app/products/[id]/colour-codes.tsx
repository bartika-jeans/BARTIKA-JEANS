"use client";

import { useState, useTransition } from "react";
import { setProductColourCode, alignColourBarcodes } from "./gallery-actions";

export function ColourCodesEditor({
  productId,
  colours,
}: {
  productId: string;
  colours: { color: string; code: string }[];
}) {
  const [codes, setCodes] = useState<Record<string, string>>(() =>
    Object.fromEntries(colours.map((c) => [c.color, c.code])),
  );
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function save() {
    setError(null);
    setNote(null);
    start(async () => {
      try {
        for (const [color, code] of Object.entries(codes)) {
          await setProductColourCode({ productId, color, code });
        }
        setNote("تم حفظ الأكواد");
      } catch (e) {
        setError(e instanceof Error ? e.message : "تعذر الحفظ");
      }
    });
  }

  function align(color: string) {
    setError(null);
    setNote(null);
    start(async () => {
      try {
        await setProductColourCode({ productId, color, code: codes[color] || "" });
        const result = await alignColourBarcodes({ productId, color });
        setNote(`تم مطابقة ${result.updated} باركود على الكود ${codes[color]}`);
      } catch (e) {
        setError(e instanceof Error ? e.message : "تعذر المطابقة");
      }
    });
  }

  return (
    <section className="panel mt-5 p-5">
      <h3 className="font-black">أكواد الموديل للألوان</h3>
      <p className="muted my-2 text-sm leading-6">
        كل لون بياخد كود الموديل بتاعه (01، 02، 03). الكود بيظهر في صفحة المنتج، وبيبقى بادئة الباركود.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {colours.map((entry) => (
          <div key={entry.color} className="rounded-xl border border-emerald-900/10 p-3">
            <p className="text-sm font-bold">{entry.color}</p>
            <div className="mt-2 flex items-center gap-2">
              <input
                className="field w-24 text-center"
                dir="ltr"
                inputMode="numeric"
                maxLength={4}
                value={codes[entry.color] ?? ""}
                onChange={(e) => setCodes((prev) => ({ ...prev, [entry.color]: e.target.value.replace(/[^0-9]/g, "") }))}
                placeholder="01"
                aria-label={`كود ${entry.color}`}
              />
              <button className="btn btn-gold text-xs" type="button" disabled={pending} onClick={() => align(entry.color)}>
                مطابقة الباركود
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button className="btn btn-primary text-sm" type="button" disabled={pending} onClick={save}>
          حفظ الأكواد
        </button>
        {note ? <span className="text-sm font-bold text-emerald-800">{note}</span> : null}
        {error ? <span className="text-sm font-bold text-red-700">{error}</span> : null}
      </div>
    </section>
  );
}
