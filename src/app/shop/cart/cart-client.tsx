"use client";

import { useEffect, useMemo, useState } from "react";
import { money } from "@/lib/money";
import Link from "next/link";
import { createOnlineOrder } from "@/app/actions";
import { readCart, writeCart, type CartLine } from "../p/[sku]/add-to-cart";
import { calculateShippingAmount } from "@/lib/shipping";
import { computeDeposit } from "@/lib/checkout";
import { sizedImage } from "@/lib/cloudinary-image";

type ShippingOption = {
  shipping_company_id: string;
  shipping_company_name: string;
  shipping_zone_id: string;
  shipping_zone_name: string;
  fee: number;
  free_shipping_threshold: number | null;
};

export function CartClient({
  shippingOptions,
  depositPercent,
  depositMinimum,
}: {
  shippingOptions: ShippingOption[];
  depositPercent: number;
  depositMinimum: number;
}) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [ready, setReady] = useState(false);
  const [method, setMethod] = useState<"delivery" | "pickup">(shippingOptions.length ? "delivery" : "pickup");
  const [zoneId, setZoneId] = useState(shippingOptions[0]?.shipping_zone_id || "");
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [submitError, setSubmitError] = useState("");

  useEffect(() => {
    setLines(readCart());
    setReady(true);
    const message = new URLSearchParams(window.location.search).get("error");
    if (message) setSubmitError(message);
  }, []);

  function update(next: CartLine[]) {
    setLines(next);
    writeCart(next);
  }

  const subtotal = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  const zone = shippingOptions.find((option) => option.shipping_zone_id === zoneId);
  const shipping = calculateShippingAmount(
    subtotal,
    method,
    zone ? { fee: zone.fee, free_shipping_threshold: zone.free_shipping_threshold } : null,
  );
  const total = subtotal + shipping;
  const deposit = useMemo(
    () => computeDeposit(total, depositPercent, depositMinimum),
    [total, depositPercent, depositMinimum],
  );
  const itemsJson = JSON.stringify(lines.map((line) => ({ variant_id: line.variantId, quantity: line.quantity })));

  if (!ready) return <p className="mt-6 text-sm text-emerald-900/60">جاري التحميل…</p>;

  if (!lines.length) {
    return (
      <div className="mt-6 rounded-2xl bg-white p-8 text-center shadow-[0_1px_2px_rgba(3,20,11,.06)]">
        <p className="text-sm font-bold text-emerald-950">السلة فاضية</p>
        <Link href="/shop" className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-emerald-900 px-6 py-3.5 text-base font-black text-white">
          تسوق الموديلات
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-5 space-y-5">
      {submitError ? (
        <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-sm font-bold text-red-800">
          {submitError}
        </p>
      ) : null}
      <ul className="space-y-3">
        {lines.map((line) => (
          <li key={line.variantId} className="flex gap-3 rounded-2xl bg-white p-3 shadow-[0_1px_2px_rgba(3,20,11,.06)]">
            {line.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={sizedImage(line.image, 200)} alt={line.name} className="h-24 w-20 rounded-xl object-cover" />
            ) : null}
            <div className="flex-1">
              <p className="text-sm font-bold text-emerald-950">{line.name}</p>
              <p className="mt-1 text-xs text-emerald-900/60">
                {line.size ? `مقاس ${line.size}` : ""}
                {line.color ? ` · ${line.color}` : ""}
              </p>
              <p className="mt-1 text-sm font-black text-gold-700">{money(line.price * line.quantity)}</p>
              <div className="mt-2 flex items-center gap-3">
                <button
                  type="button"
                  className="h-11 w-11 rounded-lg border border-emerald-950/15 text-base font-black"
                  onClick={() =>
                    update(
                      lines.map((l) =>
                        l.variantId === line.variantId ? { ...l, quantity: Math.max(1, l.quantity - 1) } : l,
                      ),
                    )
                  }
                >
                  −
                </button>
                <span className="text-sm font-bold">{line.quantity}</span>
                <button
                  type="button"
                  className="h-11 w-11 rounded-lg border border-emerald-950/15 text-base font-black"
                  onClick={() =>
                    update(
                      lines.map((l) =>
                        l.variantId === line.variantId ? { ...l, quantity: l.quantity + 1 } : l,
                      ),
                    )
                  }
                >
                  +
                </button>
                <button
                  type="button"
                  className="ms-auto flex min-h-11 items-center text-sm font-bold text-red-700"
                  onClick={() => update(lines.filter((l) => l.variantId !== line.variantId))}
                >
                  حذف
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>

      <form
        action={createOnlineOrder}
        onSubmit={(event) => {
          if (method === "delivery" && !zoneId) {
            event.preventDefault();
            setSubmitError("التوصيل غير متاح حاليًا. اختر الاستلام من الفرع، أو تواصل مع المتجر لتحديد منطقة التوصيل.");
          }
        }}
        className="space-y-3 rounded-2xl bg-white p-4 shadow-[0_1px_2px_rgba(3,20,11,.06)]"
      >
        <input type="hidden" name="items_json" value={itemsJson} />
        <input type="hidden" name="idempotency_key" value={idempotencyKey} />
        <input type="hidden" name="shipping_zone_id" value={method === "delivery" ? zoneId : ""} />
        <input type="hidden" name="payment_preference" value={method === "delivery" ? "cod" : "pickup_cash"} />

        <p className="text-sm font-black text-emerald-950">طريقة الاستلام</p>
        <div className="grid grid-cols-2 gap-2">
          {(["delivery", "pickup"] as const).map((option) => (
            <button
              key={option}
              type="button"
              disabled={option === "delivery" && !shippingOptions.length}
              onClick={() => setMethod(option)}
              className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-bold ${
                method === option ? "border-emerald-900 bg-emerald-900 text-white" : "border-emerald-950/15 text-emerald-950"
              }`}
            >
              {option === "delivery"
                ? shippingOptions.length
                  ? "توصيل للعنوان"
                  : "التوصيل غير متاح حالياً"
                : "حجز واستلام من الفرع"}
            </button>
          ))}
        </div>
        <input type="hidden" name="delivery_method" value={method} />
        {shippingOptions.length ? null : (
          <p className="rounded-xl bg-amber-50 p-3 text-xs font-bold text-amber-900">
            التوصيل غير متاح حاليًا. اختار «حجز واستلام من الفرع» وطلبك هيوصلك من المحل.
          </p>
        )}

        <label className="block text-sm font-bold text-emerald-950">
          الاسم
          <input className="field mt-1" name="customer_name" required minLength={2} maxLength={160} />
        </label>
        <label className="block text-sm font-bold text-emerald-950">
          رقم الهاتف
          <input className="field mt-1" name="customer_phone" type="tel" dir="ltr" required maxLength={30} placeholder="01xxxxxxxxx" />
        </label>

        {method === "delivery" ? (
          <>
            <label className="block text-sm font-bold text-emerald-950">
              العنوان
              <textarea className="field mt-1" name="delivery_address" required minLength={5} maxLength={400} rows={2} />
            </label>
            {shippingOptions.length ? (
              <label className="block text-sm font-bold text-emerald-950">
                منطقة التوصيل
                <select className="field mt-1" value={zoneId} onChange={(event) => setZoneId(event.target.value)}>
                  {shippingOptions.map((option) => (
                    <option key={option.shipping_zone_id} value={option.shipping_zone_id}>
                      {option.shipping_company_name} — {option.shipping_zone_name} ({money(option.fee)})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </>
        ) : null}

        <label className="block text-sm font-bold text-emerald-950">
          ملاحظات (اختياري)
          <textarea className="field mt-1" name="customer_notes" maxLength={400} rows={2} />
        </label>

        <dl className="space-y-1 border-t border-emerald-950/10 pt-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-emerald-900/70">المنتجات</dt>
            <dd className="font-bold">{money(subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-emerald-900/70">الشحن</dt>
            <dd className="font-bold">{money(shipping)}</dd>
          </div>
          <div className="flex justify-between text-base">
            <dt className="font-black">الإجمالي</dt>
            <dd className="font-black">{money(total)}</dd>
          </div>
          {deposit > 0 ? (
            <div className="flex justify-between text-emerald-800">
              <dt>
                الديبوزيت المطلوب ({depositPercent}% بحد أدنى {money(depositMinimum)})
              </dt>
              <dd className="font-black">{money(deposit)}</dd>
            </div>
          ) : null}
        </dl>

        <button type="submit" className="w-full rounded-xl bg-emerald-900 py-3 text-sm font-black text-white">
          إرسال الطلب
        </button>
      </form>
    </div>
  );
}
