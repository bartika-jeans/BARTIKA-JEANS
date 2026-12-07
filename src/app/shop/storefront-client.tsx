"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { createOnlineOrder } from "@/app/actions";
import { calculateShippingAmount } from "@/lib/shipping";
import { computeDeposit } from "@/lib/checkout";
import { availabilityLabel, isOrderable, type PublicAvailability } from "@/lib/storefront/availability";

// The shop never shows a quantity; the cart cap is silent and only stops runaway orders.
const MAX_PER_LINE = 5;

type CatalogRow = {
  product_id: string;
  product_name: string;
  product_name_en: string | null;
  category: string;
  sale_price: number;
  image_url: string | null;
  variant_id: string;
  size: string | null;
  color: string | null;
  availability: PublicAvailability;
};

type ShippingOption = {
  shipping_company_id: string;
  shipping_company_name: string;
  shipping_zone_id: string;
  shipping_zone_name: string;
  fee: number;
  free_shipping_threshold: number | null;
};

type CartLine = {
  variant_id: string;
  product_name: string;
  size: string | null;
  color: string | null;
  unit_price: number;
  quantity: number;
  image_url: string | null;
};

export function StorefrontClient({
  catalog,
  shippingOptions,
  depositPercent,
  depositMinimum,
}: {
  catalog: CatalogRow[];
  shippingOptions: ShippingOption[];
  depositPercent: number;
  depositMinimum: number;
}) {
  const [cart, setCart] = useState<CartLine[]>([]);
  // The catalog is stored in Arabic; the English name is used only when the visitor's browser asks
  // for English and the product has one. Set after mount so server and client markup match.
  const [lang, setLang] = useState<"ar" | "en">("ar");
  useEffect(() => {
    const preferred = navigator.languages?.[0] || navigator.language || "";
    setLang(preferred.toLowerCase().startsWith("en") ? "en" : "ar");
  }, []);
  const [deliveryMethod, setDeliveryMethod] = useState<"delivery" | "pickup">(
    shippingOptions.length ? "delivery" : "pickup",
  );
  const [shippingZoneId, setShippingZoneId] = useState(shippingOptions[0]?.shipping_zone_id || "");
  const [paymentPreference, setPaymentPreference] = useState<"cod" | "instapay" | "visa" | "pickup_cash">(
    shippingOptions.length ? "cod" : "pickup_cash",
  );
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locationNote, setLocationNote] = useState("");
  const [locationUrl, setLocationUrl] = useState("");

  const products = useMemo(() => {
    const groups = new Map<string, { product_id: string; name: string; category: string; price: number; image: string | null; variants: CatalogRow[] }>();
    for (const row of catalog) {
      const current = groups.get(row.product_id) || {
        product_id: row.product_id,
        name: lang === "en" && row.product_name_en ? row.product_name_en : row.product_name,
        category: row.category,
        price: Number(row.sale_price),
        image: row.image_url,
        variants: [],
      };
      current.variants.push(row);
      groups.set(row.product_id, current);
    }
    return Array.from(groups.values());
  }, [catalog, lang]);

  const subtotal = cart.reduce((sum, line) => sum + line.unit_price * line.quantity, 0);
  const selectedZone = shippingOptions.find((option) => option.shipping_zone_id === shippingZoneId);
  const shippingAmount = calculateShippingAmount(
    subtotal,
    deliveryMethod,
    selectedZone ? {
      fee: Number(selectedZone.fee),
      free_shipping_threshold: selectedZone.free_shipping_threshold === null
        ? null
        : Number(selectedZone.free_shipping_threshold),
    } : null,
  );
  const total = Math.round((subtotal + shippingAmount) * 100) / 100;
  const deposit = computeDeposit(total, depositPercent, depositMinimum);
  const cartPayload = JSON.stringify(cart.map((line) => ({
    variant_id: line.variant_id,
    quantity: line.quantity,
  })));

  function add(row: CatalogRow) {
    setCart((current) => {
      const existing = current.find((line) => line.variant_id === row.variant_id);
      if (existing) {
        if (existing.quantity >= MAX_PER_LINE) return current;
        return current.map((line) =>
          line.variant_id === row.variant_id
            ? { ...line, quantity: line.quantity + 1 }
            : line,
        );
      }
      return [...current, {
        variant_id: row.variant_id,
        product_name: lang === "en" && row.product_name_en ? row.product_name_en : row.product_name,
        size: row.size,
        color: row.color,
        unit_price: Number(row.sale_price),
        quantity: 1,
        image_url: row.image_url,
      }];
    });
  }

  function changeQuantity(variantId: string, quantity: number) {
    if (quantity < 1) {
      setCart((current) => current.filter((line) => line.variant_id !== variantId));
      return;
    }
    const row = catalog.find((item) => item.variant_id === variantId);
    if (!row || quantity > MAX_PER_LINE) return;
    setCart((current) => current.map((line) =>
      line.variant_id === variantId ? { ...line, quantity } : line,
    ));
  }

  function shareLocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationNote("المتصفح لا يدعم تحديد الموقع؛ الصق رابط الموقع من خرائط جوجل بدلًا من ذلك.");
      return;
    }
    setLocationNote("جارٍ تحديد موقعك...");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Math.round(position.coords.latitude * 1e6) / 1e6;
        const lng = Math.round(position.coords.longitude * 1e6) / 1e6;
        setLocation({ lat, lng });
        setLocationNote(
          "تم تحديد موقعك بدقة " + Math.round(position.coords.accuracy) + " متر. راجع العنوان المكتوب فوق وأكمل التفاصيل.",
        );
      },
      (error) => {
        setLocationNote(
          error.code === error.PERMISSION_DENIED
            ? "لم يتم السماح بالوصول للموقع. الصق رابط موقعك من خرائط جوجل بدلًا من ذلك."
            : "تعذر تحديد الموقع. الصق رابط موقعك من خرائط جوجل بدلًا من ذلك.",
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  }

  function changeDeliveryMethod(value: "delivery" | "pickup") {
    setDeliveryMethod(value);
    if (value === "delivery") {
      setPaymentPreference("cod");
      setShippingZoneId(shippingOptions[0]?.shipping_zone_id || "");
    } else {
      setPaymentPreference("pickup_cash");
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_390px]">
      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-2xl font-black">تسوق أحدث المنتجات</h2>
            <p className="muted mt-1 text-sm">اختر المقاس واللون المتاحين وأضفهما إلى سلتك.</p>
          </div>
          <span className="rounded-full bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-900">{products.length} موديل</span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {products.map((product) => (
            <article key={product.product_id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="relative aspect-[4/3] bg-slate-100">
                {product.image ? (
                  <Image src={product.image} alt={product.name} fill sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 33vw" unoptimized className="object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center text-5xl">👖</div>
                )}
              </div>
              <div className="p-4">
                <p className="muted text-xs">{product.category}</p>
                <h3 className="mt-1 font-black">{product.name}</h3>
                <p className="mt-2 text-lg font-black text-emerald-900">{product.price.toFixed(2)} ج.م</p>
                <div className="mt-3 grid gap-2">
                  {product.variants.map((variant) => (
                    <div key={variant.variant_id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-2">
                      <div className="text-xs">
                        <b>{variant.size || "مقاس موحد"}</b>
                        {variant.color ? <span className="muted"> · {variant.color}</span> : null}
                        <p className={isOrderable(variant.availability) ? "mt-1 font-bold text-emerald-700" : "mt-1 font-bold text-red-600"}>
                          {availabilityLabel(variant.availability)}
                        </p>
                      </div>
                      <button type="button" className="btn btn-primary text-xs" onClick={() => add(variant)} disabled={!isOrderable(variant.availability)}>
                        أضف للسلة
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </article>
          ))}
          {!products.length ? (
            <div className="panel p-6 text-center muted sm:col-span-2 xl:col-span-3">لا توجد منتجات متاحة للعرض حاليًا.</div>
          ) : null}
        </div>
      </section>

      <aside className="panel sticky top-4 p-5">
        <h2 className="text-xl font-black">سلة التسوق</h2>
        <p className="muted mt-1 text-xs">{cart.length} أصناف مختلفة</p>
        <div className="my-4 space-y-3">
          {cart.map((line) => (
            <div key={line.variant_id} className="border-b border-slate-100 pb-3">
              <div className="flex justify-between gap-2">
                <b className="text-sm">{line.product_name}</b>
                <b className="text-sm">{(line.unit_price * line.quantity).toFixed(2)} ج.م</b>
              </div>
              <p className="muted mt-1 text-xs">{line.size || "مقاس موحد"}{line.color ? " · " + line.color : ""}</p>
              <div className="mt-2 flex items-center gap-2">
                <button type="button" className="rounded border px-3 py-1" onClick={() => changeQuantity(line.variant_id, line.quantity - 1)}>−</button>
                <span className="text-sm font-bold">{line.quantity}</span>
                <button type="button" className="rounded border px-3 py-1" onClick={() => changeQuantity(line.variant_id, line.quantity + 1)}>+</button>
                <button type="button" className="mr-auto text-xs text-red-700 underline" onClick={() => changeQuantity(line.variant_id, 0)}>حذف</button>
              </div>
            </div>
          ))}
          {!cart.length ? <p className="muted py-4 text-center text-sm">السلة فارغة. أضف منتجًا للمتابعة.</p> : null}
        </div>

        <form action={createOnlineOrder} className="space-y-3">
          <input type="hidden" name="items_json" value={cartPayload} />
          <input type="hidden" name="idempotency_key" value={idempotencyKey} />
          <input type="hidden" name="shipping_zone_id" value={deliveryMethod === "delivery" ? shippingZoneId : ""} />

          <label className="block text-sm font-bold">
            الاسم
            <input className="field mt-1" name="customer_name" required minLength={2} maxLength={160} />
          </label>
          <label className="block text-sm font-bold">
            رقم الهاتف
            <input className="field mt-1" name="customer_phone" type="tel" dir="ltr" required maxLength={30} placeholder="01xxxxxxxxx" />
          </label>

          <label className="block text-sm font-bold">
            طريقة الاستلام
            <select className="field mt-1" name="delivery_method" value={deliveryMethod} onChange={(event) => changeDeliveryMethod(event.target.value as "delivery" | "pickup")}>
              <option value="delivery" disabled={!shippingOptions.length}>توصيل للعنوان</option>
              <option value="pickup">استلام من الفرع</option>
            </select>
          </label>

          {deliveryMethod === "delivery" ? (
            <>
              <label className="block text-sm font-bold">
                شركة الشحن والمنطقة
                <select className="field mt-1" value={shippingZoneId} onChange={(event) => setShippingZoneId(event.target.value)} required>
                  <option value="">اختر المنطقة وشركة الشحن</option>
                  {shippingOptions.map((option) => (
                    <option key={option.shipping_zone_id} value={option.shipping_zone_id}>
                      {option.shipping_company_name} · {option.shipping_zone_name} · {Number(option.fee).toFixed(2)} ج.م
                    </option>
                  ))}
                </select>
              </label>
              {selectedZone?.free_shipping_threshold !== null && selectedZone?.free_shipping_threshold !== undefined ? (
                <p className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-900">
                  شحن مجاني عند وصول قيمة المنتجات إلى {Number(selectedZone.free_shipping_threshold).toFixed(2)} ج.م
                </p>
              ) : null}
              <label className="block text-sm font-bold">
                عنوان التوصيل
                <textarea className="field mt-1" name="delivery_address" required minLength={5} maxLength={500} rows={2} placeholder="المحافظة، الحي، الشارع، رقم العقار، علامة مميزة" />
              </label>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-sm font-bold">موقع التوصيل على الخريطة (اختياري)</p>
                <p className="muted mt-1 text-[11px] leading-5">
                  يوفّر على المندوب وقتًا ويمنع الأخطاء. يمكنك إرسال موقعك الحالي أو لصق رابط من خرائط جوجل.
                </p>
                <button type="button" className="btn mt-2 w-full border border-emerald-200 text-emerald-900" onClick={shareLocation}>
                  📍 استخدم موقعي الحالي
                </button>
                {locationNote ? <p className="mt-2 text-[11px] leading-5 text-emerald-900">{locationNote}</p> : null}
                {location ? (
                  <p className="muted mt-1 text-[11px]">
                    الإحداثيات: <span dir="ltr">{location.lat}, {location.lng}</span>{" "}
                    <button type="button" className="underline" onClick={() => { setLocation(null); setLocationNote(""); }}>إزالة</button>
                  </p>
                ) : null}
                <input type="hidden" name="delivery_lat" value={location ? String(location.lat) : ""} />
                <input type="hidden" name="delivery_lng" value={location ? String(location.lng) : ""} />
                <label className="mt-2 block text-xs font-bold">
                  أو الصق رابط الموقع (خرائط جوجل)
                  <input
                    className="field mt-1"
                    name="delivery_location_url"
                    dir="ltr"
                    maxLength={400}
                    value={locationUrl}
                    onChange={(event) => setLocationUrl(event.target.value)}
                    placeholder="https://maps.app.goo.gl/..."
                  />
                </label>
              </div>
            </>
          ) : (
            <>
              <input type="hidden" name="delivery_address" value="" />
              <input type="hidden" name="delivery_lat" value="" />
              <input type="hidden" name="delivery_lng" value="" />
              <input type="hidden" name="delivery_location_url" value="" />
            </>
          )}

          <label className="block text-sm font-bold">
            طريقة الدفع المفضلة
            <select className="field mt-1" name="payment_preference" value={paymentPreference} onChange={(event) => setPaymentPreference(event.target.value as typeof paymentPreference)}>
              {deliveryMethod === "delivery" ? (
                <>
                  <option value="cod">الدفع عند الاستلام</option>
                  <option value="instapay">InstaPay</option>
                  <option value="visa">Visa</option>
                </>
              ) : (
                <>
                  <option value="pickup_cash">نقدًا عند الاستلام من الفرع</option>
                  <option value="instapay">InstaPay</option>
                  <option value="visa">Visa</option>
                </>
              )}
            </select>
          </label>

          <label className="block text-sm font-bold">
            ملاحظات (اختياري)
            <textarea className="field mt-1" name="customer_notes" rows={2} maxLength={500} />
          </label>

          <div className="rounded-xl border border-slate-100 p-3 text-sm">
            <div className="flex justify-between"><span>قيمة المنتجات</span><b>{subtotal.toFixed(2)} ج.م</b></div>
            <div className="mt-2 flex justify-between"><span>الشحن</span><b>{deliveryMethod === "pickup" ? "مجاني" : selectedZone ? (shippingAmount === 0 ? "مجاني" : shippingAmount.toFixed(2) + " ج.م") : "اختر المنطقة"}</b></div>
            <div className="mt-3 flex justify-between border-t pt-3 text-base"><b>الإجمالي شامل الشحن</b><b className="text-lg text-emerald-900">{total.toFixed(2)} ج.م</b></div>
            {deposit > 0 ? (
              <div className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                <div className="flex justify-between"><b>العربون المطلوب ({depositPercent}%)</b><b>{deposit.toFixed(2)} ج.م</b></div>
                <div className="mt-1 flex justify-between"><span>المتبقي عند التسليم</span><span>{(total - deposit).toFixed(2)} ج.م</span></div>
              </div>
            ) : null}
          </div>

          <button className="btn btn-primary w-full" disabled={!cart.length || (deliveryMethod === "delivery" && !selectedZone)}>
            إرسال طلب الشراء
          </button>
          <p className="muted text-[11px] leading-5">
            رسوم الشحن تظهر قبل تأكيد الطلب وتُحسب نهائيًا على الخادم.{deposit > 0 ? " بعد إرسال الطلب ستظهر لك بيانات تحويل العربون على InstaPay وتأكيده من المتجر قبل تجهيز الطلب." : ""} اختيار InstaPay أو Visa يسجل تفضيل الدفع فقط؛ لا يُعد التحويل أو الدفع مؤكدًا حتى يراجعه المتجر. الطلب غير مدفوع حتى يسجل Admin التحصيل بعد التحقق الفعلي. يتم حجز المقاسات 24 ساعة؛ والطلب غير المدفوع يُلغى تلقائيًا بعد انتهاء المدة وتعود الكمية للمخزون.
          </p>
        </form>
      </aside>
    </div>
  );
}
