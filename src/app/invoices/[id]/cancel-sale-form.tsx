"use client";

import { useActionState, useState } from "react";
import { cancelSale } from "@/app/actions";
import { initialActionState } from "@/lib/action-result";
import { money } from "@/lib/money";

// Cancelling keeps the invoice and its number; it reverses what the sale did and marks the invoice
// «ملغية». The reason is required because the record is what he shows when the numbers are asked about.
export function CancelSaleForm({
  saleId,
  invoiceNumber,
  paid,
}: {
  saleId: string;
  invoiceNumber: number;
  paid: number;
}) {
  const [state, formAction, pending] = useActionState(cancelSale, initialActionState);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState("cash");

  if (!open) {
    return (
      <button
        type="button"
        className="btn border border-red-300 text-red-800"
        onClick={() => setOpen(true)}
      >
        إلغاء الفاتورة
      </button>
    );
  }

  return (
    <form action={formAction} className="panel w-full space-y-3 border border-red-200 p-4">
      <input type="hidden" name="sale_id" value={saleId} />
      <p className="text-sm font-bold text-red-900">
        إلغاء الفاتورة #{invoiceNumber}: كل قطعة ترجع للمخزون، والمبلغ والنقاط والرصيد يرجعوا زي ما
        كانوا، والفاتورة تفضل في السجل برقمها ومعلّمة «ملغية».
      </p>
      <label className="block text-sm font-bold">
        سبب الإلغاء
        <textarea
          className="field mt-1 min-h-16"
          name="reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={500}
          minLength={4}
          required
          placeholder="مثال: العميل رجع الفاتورة كاملة قبل ما يخرج"
        />
      </label>
      {paid > 0 ? (
        <label className="block text-sm font-bold">
          طريقة رد المبلغ المدفوع ({money(paid)})
          <select
            className="field mt-1"
            name="refund_method"
            value={method}
            onChange={(event) => setMethod(event.target.value)}
            required
          >
            <option value="" disabled>
              اختر الطريقة
            </option>
            <option value="cash">كاش</option>
            <option value="instapay">InstaPay</option>
            <option value="visa">Visa</option>
            <option value="store_credit">رصيد للعميل عندنا</option>
          </select>
          <span className="muted mt-1 block text-xs">
            الكاش بيتسجل في ورديتك المفتوحة؛ لو وردية البيع اتقفلت، الاسترداد بيتحسب على الوردية
            الحالية ويتسجل إن الإلغاء عدّى على يوم مقفول.
          </span>
        </label>
      ) : null}
      {state.message ? (
        <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-800">
          {state.message}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={pending || reason.trim().length < 4}>
          {pending ? "جاري الإلغاء…" : "تأكيد الإلغاء"}
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)} disabled={pending}>
          تراجع
        </button>
      </div>
    </form>
  );
}
