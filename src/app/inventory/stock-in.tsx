"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { adjustStock } from "@/app/actions";

/** Small inline "+ كمية": type how many came in, confirm, done. Minus numbers correct a count. */
export function StockIn({ variantId, label, stock }: { variantId: string; label: string; stock: number }) {
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState("");
  if (!open) {
    return (
      <button type="button" className="btn btn-gold px-3 py-1 text-xs" onClick={() => setOpen(true)}>
        + كمية
      </button>
    );
  }
  const n = Number(qty.replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x660)));
  const valid = Number.isInteger(n) && n !== 0;
  return (
    <ActionForm
      action={adjustStock}
      className="flex min-w-[150px] flex-wrap items-center gap-1"
    >
      <input type="hidden" name="variant_id" value={variantId} />
      <input
        name="delta"
        value={qty}
        onChange={(e) => setQty(e.target.value)}
        inputMode="numeric"
        autoFocus
        placeholder="العدد"
        aria-label="الكمية"
        className="field w-16 px-2 py-1 text-center text-sm"
      />
      <button
        className="btn btn-primary px-3 py-1 text-xs"
        disabled={!valid}
        onClick={(e) => {
          const after = stock + n;
          const ok = window.confirm(
            `${label}\nالرصيد الحالي: ${stock.toLocaleString("ar-EG")}\n${n > 0 ? "إضافة" : "خصم"}: ${Math.abs(n).toLocaleString("ar-EG")}\nالرصيد بعد التعديل: ${after.toLocaleString("ar-EG")}`,
          );
          if (!ok) e.preventDefault();
        }}
      >
        تأكيد
      </button>
      <button type="button" className="btn px-2 py-1 text-xs" onClick={() => { setOpen(false); setQty(""); }}>
        إلغاء
      </button>
    </ActionForm>
  );
}
