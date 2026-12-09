"use client";
import { STALE_BUILD_EVENT } from "@/components/stale-build-guard";
import { InvoiceBlockBanner } from "./invoice-block-banner";
import { isStaleBuildError } from "@/lib/build-id";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { cairoDateTime, cairoTime } from "@/lib/cairo-time";
import { money } from "@/lib/money";
import { emptyCartCouponMessage } from "@/lib/pos-coupon";
import { arabicDigits } from "@/lib/date-input";
import { QRCodeSVG } from "qrcode.react";
import { STORE_MAP_URL, publicUrl } from "@/lib/receipt-config";
import { applyCoupon, checkoutSale, lookupCustomerByPhone } from "@/app/actions";
import { maxRedeemablePoints, pointsToMoney } from "@/lib/loyalty";
import { switchCartVariant, variantAlternatives } from "@/lib/pos-variants";
import {
  cachePosCatalog,
  enqueueOfflineSale,
  listOfflineSales,
  readCachedPosCatalog,
  readDeviceCode,
  readInvoiceBlock,
  saveInvoiceBlock,
  updateOfflineSale,
  type OfflineSaleRecord,
  type OfflineSalePayload,
} from "@/lib/offline-pos";

type Item = {
  variant_id: string;
  product_id?: string | null;
  product_name: string;
  sku: string;
  barcode: string;
  size: string | null;
  color: string | null;
  price: number;
  stock: number;
};

type PaymentMethod = "cash" | "instapay" | "visa" | "store_credit";

const paymentLabels: Record<PaymentMethod, string> = {
  cash: "نقدي",
  instapay: "InstaPay",
  visa: "فيزا",
  store_credit: "رصيد المتجر",
};

type CartLine = { variant_id: string; name: string; price: number; qty: number; stock: number };
type HeldCart = { id: string; label: string; lines: CartLine[]; discount: number; customer: string; at: string };
const HELD_KEY = "bartika-held-carts";

export default function POSClient({
  catalog,
  maxDiscount,
  store,
  customers = [],
  cashSessionOpen = true,
}: {
  catalog: Item[];
  maxDiscount: number;
  store: Record<string, unknown> & { receipt_config?: { location_url?: string } };
  /** Cached for the offline admin page; not used by the POS screen itself. */
  customers?: { id: string; name: string | null; phone: string | null }[];
  cashSessionOpen?: boolean;
}) {
  const qrRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<
    {
      variant_id: string;
      name: string;
      price: number;
      qty: number;
      stock: number;
      product_id?: string | null;
      size?: string | null;
      color?: string | null;
    }[]
  >([]);
  const [discount, setDiscount] = useState(0);
  const [couponCode, setCouponCode] = useState("");
  const [coupon, setCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [couponMessage, setCouponMessage] = useState("");
  const [couponPending, setCouponPending] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [secondMethod, setSecondMethod] = useState<PaymentMethod>("instapay");
  const [paid, setPaid] = useState("");
  const [secondPaid, setSecondPaid] = useState("");
  const [reference, setReference] = useState("");
  const [customer, setCustomer] = useState("");
  const [customerName, setCustomerName] = useState("");
  // Points the customer spends on this invoice. The balance is read from the ledger when the
  // phone is entered; the money value is priced here and checked again by the database.
  const [pointsBalance, setPointsBalance] = useState<number | null>(null);
  const [pointsInput, setPointsInput] = useState("");
  const [message, setMessage] = useState("");
  const [lastSaleId, setLastSaleId] = useState("");
  const [printFrameSrc, setPrintFrameSrc] = useState("");
  const [autoPrint, setAutoPrint] = useState(false);
  const [heldCarts, setHeldCarts] = useState<HeldCart[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const [busy, start] = useTransition();
  // One sale per cart: the key is made once and reused, and a second tap while the first
  // request is still in flight does nothing. Without this a double tap made two invoices.
  const saleKey = useRef<string>(crypto.randomUUID());
  const inFlight = useRef(false);
  const [isOnline, setIsOnline] = useState(true);
  const [offlineRecords, setOfflineRecords] = useState<OfflineSaleRecord[]>([]);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const syncingOfflineRef = useRef(false);
  const syncOfflineQueueRef = useRef<() => Promise<void>>(async () => {});

  const refreshOfflineQueue = useCallback(async () => {
    try {
      const records = await listOfflineSales();
      setOfflineRecords(records.filter((record) => record.status !== "synced"));
    } catch {
      // IndexedDB may be unavailable in private browsing; online POS remains usable.
    }
  }, []);

  useEffect(() => {
    const updateConnection = () => {
      const online = navigator.onLine;
      setIsOnline(online);
      if (online) void syncOfflineQueueRef.current();
    };
    updateConnection();
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    // QR codes are cached as SVG text so the offline receipt can print them without a library.
    const svgs = qrRef.current?.querySelectorAll("svg");
    void (async () => {
      // A shop data reset looks like an empty server catalog while the device still holds products.
      // Record that on the snapshot so the offline page refuses to sell items that no longer exist.
      let resetAt: string | undefined;
      try {
        const previous = await readCachedPosCatalog();
        resetAt =
          catalog.length > 0
            ? undefined
            : (previous?.items?.length || 0) > 0
              ? previous?.resetAt || new Date().toISOString()
              : previous?.resetAt;
      } catch {
        resetAt = undefined;
      }
      // Server-side report numbers, cached so the offline page can show them with an "as of" time.
      let reports;
      try {
        const response = await fetch("/api/offline-snapshot/reports", { credentials: "same-origin" });
        if (response.ok) reports = await response.json();
      } catch {
        reports = undefined;
      }
      await cachePosCatalog({
        items: catalog,
        maxDiscount,
        store: { ...store, qr_links_svg: svgs?.[0]?.outerHTML || "", qr_map_svg: svgs?.[1]?.outerHTML || "" },
        customers,
        reports,
        resetAt,
      });
    })().catch(() => {});
    void refreshOfflineQueue();
    return () => {
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
    };
  }, [catalog, maxDiscount, store, customers, refreshOfflineQueue]);

  // Offline sale: the offline POS page creates the temporary invoice, local number and receipt.
  function handOffToOfflinePos(payload: OfflineSalePayload) {
    try {
      localStorage.setItem("bartika-offline-handoff", JSON.stringify(payload));
      window.location.href = "/offline-pos.html";
      return true;
    } catch {
      return false;
    }
  }

  async function syncOfflineQueue() {
    if (!navigator.onLine) {
      setMessage("لا يوجد اتصال بالإنترنت. ستظل الفواتير محفوظة على هذا الجهاز.");
      return;
    }
    if (syncingOfflineRef.current) return;
    syncingOfflineRef.current = true;
    setSyncingOffline(true);
    try {
      const records = (await listOfflineSales()).filter((record) => record.status === "pending");
      for (const record of records) {
        try {
          const response = await fetch("/api/offline-sales/sync", {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(record.payload),
          });
          const body = await response.json().catch(() => ({}));
          if (response.status === 401) {
            setMessage(body.error || "سجل الدخول مرة أخرى قبل مزامنة المبيعات.");
            break;
          }
          if (response.status >= 500 || response.status === 404) {
            await updateOfflineSale({ ...record, status: "pending", error: "الخادم غير متاح مؤقتًا؛ ستتم إعادة المحاولة." });
            break;
          }
          if (!response.ok) {
            await updateOfflineSale({
              ...record,
              status: "needs_review",
              error: body.error || "تعذر اعتماد الفاتورة؛ راجع المخزون والوردية والصلاحيات.",
            });
            continue;
          }
          const sale = body.sale && typeof body.sale === "object" ? body.sale : {};
          await updateOfflineSale({
            ...record,
            status: "synced",
            error: undefined,
            sale_id: typeof sale.id === "string" ? sale.id : undefined,
            invoice_number: typeof sale.invoice_number === "number" ? sale.invoice_number : undefined,
          });
        } catch (error) {
          await updateOfflineSale({
            ...record,
            status: "pending",
            error: error instanceof Error ? error.message : "تعذر الاتصال بالخادم",
          });
          break;
        }
      }
      await refreshOfflineQueue();
      // Only speak when there was something to sync: a till with an empty queue must not open on a
      // warning that reads like invoices need reviewing.
      if (records.length > 0) {
        setMessage("انتهت محاولة المزامنة. راجع الفواتير التي تحتاج مراجعة قبل اعتبارها معتمدة.");
      }
    } finally {
      syncingOfflineRef.current = false;
      setSyncingOffline(false);
    }
  }

  syncOfflineQueueRef.current = syncOfflineQueue;

  // The invoice-number block is reserved by the sync worker from the cloud, so every till in
  // the shop draws from one sequence. The till only consumes it, at the moment of the sale.

  const [inStockOnly, setInStockOnly] = useState(false);
  const filtered = useMemo(
    () =>
      catalog
        .filter((product) => !inStockOnly || product.stock > 0)
        .filter((product) =>
          (
            product.product_name +
            " " +
            product.sku +
            " " +
            product.barcode +
            " " +
            (product.size || "") +
            " " +
            (product.color || "")
          )
            .toLowerCase()
            .includes(query.toLowerCase()),
        )
        // In stock first; the order inside each group stays as the catalogue gave it.
        .sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0)),
    [catalog, query, inStockOnly],
  );

  const subtotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  const afterPercent = Math.round(subtotal * (1 - discount / 100) * 100) / 100;
  // The database answered what the code takes off when it was applied; never more than what is left.
  const couponDiscount = coupon ? Math.min(coupon.discount, afterPercent) : 0;
  const total = Math.round((afterPercent - couponDiscount) * 100) / 100;
  // 0 while the shop has not set a point value in settings, which switches spending off.
  const pointValue = Number((store as Record<string, unknown>).loyalty_point_value || 0);
  const pointsUsed = Math.max(0, Math.floor(Number(pointsInput || 0) || 0));
  const pointsMoney = pointsToMoney(pointsUsed, pointValue);
  const maxPoints = maxRedeemablePoints(pointsBalance ?? 0, pointValue, Math.max(0, total));
  const firstAmount = paid === "" ? (secondPaid ? 0 : Math.max(0, Math.round((total - pointsMoney) * 100) / 100)) : Number(paid);
  const secondAmount = Number(secondPaid || 0);
  const paidValue = firstAmount + secondAmount;

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(HELD_KEY) || "[]");
      if (Array.isArray(saved)) setHeldCarts(saved as HeldCart[]);
    } catch {
      // Ignore a corrupt saved list; held carts are a convenience only.
    }
  }, []);

  function saveHeld(next: HeldCart[]) {
    setHeldCarts(next);
    try {
      localStorage.setItem(HELD_KEY, JSON.stringify(next));
    } catch {
      setMessage("تعذر حفظ الفاتورة المعلّقة على هذا الجهاز.");
    }
  }

  function holdCart() {
    if (!cart.length) return setMessage("لا توجد أصناف لتعليقها");
    const label = customer.trim() || "فاتورة " + (heldCarts.length + 1);
    saveHeld([
      ...heldCarts,
      { id: crypto.randomUUID(), label, lines: cart, discount, customer, at: new Date().toISOString() },
    ]);
    setCart([]);
    setPaid("");
    setSecondPaid("");
    setCustomer("");
    setPointsInput("");
    setPointsBalance(null);
    setReference("");
    setDiscount(0);
    setMessage("تم تعليق الفاتورة. يمكنك استرجاعها من قائمة الفواتير المعلّقة.");
    searchRef.current?.focus();
  }

  function resumeCart(held: HeldCart) {
    if (cart.length) return setMessage("علّق الفاتورة الحالية أو أفرغها قبل استرجاع فاتورة معلّقة.");
    // Prices and stock may have changed since the cart was held, so refresh them from the catalog.
    const lines: CartLine[] = [];
    let adjusted = false;
    for (const line of held.lines) {
      const fresh = catalog.find((item) => item.variant_id === line.variant_id);
      if (!fresh || fresh.stock < 1) {
        adjusted = true;
        continue;
      }
      const qty = Math.min(line.qty, fresh.stock);
      if (qty !== line.qty || fresh.price !== line.price) adjusted = true;
      lines.push({ ...line, price: fresh.price, stock: fresh.stock, qty });
    }
    setCart(lines);
    setDiscount(Math.min(held.discount, maxDiscount));
    setCustomer(held.customer);
    saveHeld(heldCarts.filter((entry) => entry.id !== held.id));
    setMessage(adjusted ? "تم استرجاع الفاتورة مع تحديث الأسعار أو الكميات المتاحة. راجعها قبل الإتمام." : "تم استرجاع الفاتورة المعلّقة.");
  }

  function deleteHeld(id: string) {
    saveHeld(heldCarts.filter((entry) => entry.id !== id));
  }

  function handleSearchKey(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setQuery("");
      return;
    }
    if (event.key !== "Enter") return;
    event.preventDefault();
    const code = query.trim().toLowerCase();
    if (!code) return;
    // Barcode scanners type the code and press Enter: exact barcode or SKU wins, else a single search hit.
    const exact = catalog.find((item) => item.barcode.toLowerCase() === code || item.sku.toLowerCase() === code);
    const target = exact || (filtered.length === 1 ? filtered[0] : undefined);
    if (!target) {
      setMessage(filtered.length ? "اختر الصنف المطلوب من النتائج." : "لا يوجد صنف بهذا الكود أو الاسم.");
      return;
    }
    if (target.stock < 1) {
      setMessage("الصنف غير متاح في المخزون: " + target.product_name);
    } else {
      add(target);
      setMessage("");
    }
    setQuery("");
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "F2") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function add(product: Item) {
    setCart((old) => {
      const found = old.find((item) => item.variant_id === product.variant_id);
      if (found) {
        return old.map((item) =>
          item.variant_id === product.variant_id
            ? { ...item, qty: Math.min(item.stock, item.qty + 1) }
            : item,
        );
      }
      return [
        ...old,
        {
          variant_id: product.variant_id,
          name:
            product.product_name +
            " · " +
            [product.size, product.color].filter(Boolean).join(" / "),
          price: product.price,
          qty: 1,
          stock: product.stock,
          product_id: product.product_id ?? null,
          size: product.size,
          color: product.color,
        },
      ];
    });
  }

  useEffect(() => {
    setAutoPrint(localStorage.getItem("bartika-auto-print") === "1");
  }, []);

  function toggleAutoPrint(value: boolean) {
    setAutoPrint(value);
    localStorage.setItem("bartika-auto-print", value ? "1" : "0");
  }

  // Loads the invoice in a hidden frame; the invoice page prints itself with the saved receipt size.
  function printReceipt(saleId: string) {
    setPrintFrameSrc("");
    window.setTimeout(() => setPrintFrameSrc("/invoices/" + saleId + "?autoprint=1"), 50);
  }

  function finish() {
    setMessage("");

    if (!cart.length) return setMessage("أضف صنفًا أولًا");
    if (pointsUsed > 0) {
      // Points are a live balance in the database, exactly like store credit: never queued offline.
      if (!navigator.onLine) return setMessage("النقاط تحتاج اتصالًا بالإنترنت؛ لا يمكن استخدامها بدون اتصال");
      if (!customer.trim()) return setMessage("النقاط تحتاج رقم عميل على الفاتورة");
      if (pointsBalance === null) return setMessage("اكتب رقم العميل واطلع من الحقل لتحديث رصيد النقاط");
      if (pointsUsed > pointsBalance) return setMessage("نقاط العميل لا تكفي");
      if (pointsMoney > total + 0.004) return setMessage("قيمة النقاط أكبر من إجمالي الفاتورة");
      if (pointsUsed > maxPoints) return setMessage("قلل النقاط المستخدمة لتغطية المتبقي");
    }
    if (
      firstAmount < 0 ||
      secondAmount < 0 ||
      paidValue > Math.round((total - pointsMoney) * 100) / 100 ||
      (total - pointsMoney > 0.004 && paidValue <= 0)
    ) {
      return setMessage("راجع المبالغ المدفوعة والإجمالي");
    }
    if (paidValue + pointsMoney < total - 0.004 && !customer.trim()) {
      return setMessage("أدخل رقم هاتف العميل عند وجود مبلغ متبقٍ");
    }

    // Store credit is a balance in the database: spending it needs a live check, so it is
    // never queued offline (two devices offline could spend the same balance twice).
    if (!navigator.onLine && (method === "store_credit" || secondMethod === "store_credit")) {
      return setMessage("رصيد المتجر يحتاج اتصالًا بالإنترنت؛ لا يمكن استخدامه بدون اتصال");
    }

    if (inFlight.current) return;
    inFlight.current = true;

    const payload: OfflineSalePayload = {
      idempotency_key: saleKey.current,
      items: cart.map((item) => ({
        variant_id: item.variant_id,
        quantity: item.qty,
      })),
      payments: [
        ...(firstAmount > 0 ? [{ method, amount: firstAmount, reference }] : []),
        ...(secondAmount > 0 ? [{ method: secondMethod, amount: secondAmount, reference }] : []),
        ...(pointsMoney > 0 ? [{ method: "loyalty_points" as const, amount: pointsMoney }] : []),
      ],
      discount_percent: discount,
      coupon_code: coupon?.code,
      customer_phone: customer || undefined,
      customer_name: customerName.trim() || undefined,
    };

    start(async () => {
      try {
        if (!navigator.onLine) {
          if (handOffToOfflinePos(payload)) return;
          await enqueueOfflineSale(payload);
          await refreshOfflineQueue();
          setMessage("تم حفظ العملية على هذا الجهاز كفاتورة مؤقتة. تُعتمد بعد المزامنة.");
        } else {
          const result = await checkoutSale(payload);
          if (!result.ok) {
            // The cart stays exactly as it was so the cashier can fix the cause and retry.
            setMessage(result.error);
            return;
          }
          const sale = result.sale || {};
          const invoiceLabel =
            typeof sale.invoice_number === "number"
              ? String(sale.invoice_number)
              : typeof sale.id === "string"
                ? sale.id
                : "";
          setMessage("تم إنشاء الفاتورة رقم " + invoiceLabel);
          const saleId = typeof sale.id === "string" ? sale.id : "";
          setLastSaleId(saleId);
          if (saleId && autoPrint) printReceipt(saleId);
        }
        setCart([]);
        setPaid("");
        setSecondPaid("");
        setCustomer("");
        setCustomerName("");
        setReference("");
        setDiscount(0);
        saleKey.current = crypto.randomUUID();
      } catch (error) {
        if (!navigator.onLine || error instanceof TypeError) {
          // Same idempotency key: if the server did get the sale, the sync cannot duplicate it.
          if (handOffToOfflinePos(payload)) return;
          await enqueueOfflineSale(payload);
          await refreshOfflineQueue();
          setMessage("انقطع الاتصال أثناء الحفظ؛ تم الاحتفاظ بالعملية محليًا بنفس رقم التكرار لمنع إصدار فاتورتين. المزامنة مطلوبة.");
        } else if (isStaleBuildError(error instanceof Error ? error.message : "")) {
          // The tab is running an older build: the action it called no longer exists. Say what to
          // do instead of showing the Next.js message in the middle of a sale.
          window.dispatchEvent(new Event(STALE_BUILD_EVENT));
          setMessage("النسخة اللي على الشاشة قديمة بعد تحديث الموقع. اضغط «تحديث الآن» في الشريط تحت، والسلة هتفضل زي ما هي، ثم اعتمد البيع.");
        } else {
          setMessage(error instanceof Error ? error.message : "تعذر إتمام البيع");
        }
      } finally {
        inFlight.current = false;
      }
    });
  }

  const [cartInView, setCartInView] = useState(false);
  useEffect(() => {
    const el = document.getElementById("cart");
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setCartInView(entry.intersectionRatio > 0.25), { threshold: [0, 0.25, 0.5] });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <main className="grid gap-5 pb-24 xl:grid-cols-[1.4fr_1fr] xl:pb-0">
      <InvoiceBlockBanner refreshKey={offlineRecords.length} />
      <div ref={qrRef} hidden aria-hidden="true">
        <QRCodeSVG value={publicUrl("/links")} size={84} level="H" marginSize={3} />
        <QRCodeSVG value={store.receipt_config?.location_url || STORE_MAP_URL} size={84} level="H" marginSize={3} />
      </div>
      <section className="panel p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-black">الكاشير ونقطة البيع</h2>
          <div className="flex flex-wrap items-center gap-2">
            <span className={"rounded-full px-3 py-2 text-xs font-bold " + (isOnline ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900")}>
              {isOnline ? "متصل" : "دون اتصال"}
            </span>
            <a className="btn border text-xs" href="/offline-pos.html">فتح واجهة البيع Offline</a>
          </div>
        </div>
        {!cashSessionOpen ? (
          <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm">
            <b>الوردية ستُفتح تلقائيًا مع أول فاتورة</b> وتظل مفتوحة حتى تغلقها بنفسك من
            <a className="mx-1 font-bold text-emerald-800 underline" href="/cash">صفحة الخزينة</a>
            ، ويبدأ رصيدها بما تم عدّه في آخر إغلاق.
          </div>
        ) : null}
        {offlineRecords.length ? (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <b className="text-sm">فواتير محفوظة على الجهاز: {offlineRecords.length}</b>
                <p className="muted mt-1 text-xs">غير معتمدة حتى تظهر برقم فاتورة بعد المزامنة.</p>
              </div>
              <button type="button" className="btn btn-primary" disabled={!isOnline || syncingOffline} onClick={syncOfflineQueue}>
                {syncingOffline ? "جارٍ المزامنة…" : "مزامنة الفواتير"}
              </button>
            </div>
            <ul className="mt-3 space-y-1 text-xs">
              {offlineRecords.slice(0,5).map((record) => (
                <li key={record.idempotency_key}>
                  {cairoDateTime(record.created_at)} ·
                  {record.status === "needs_review" ? " تحتاج مراجعة" : " بانتظار المزامنة"}
                  {record.error ? " · " + record.error : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {!isOnline ? (
          <p className="mb-4 rounded-lg bg-amber-50 p-3 text-xs leading-6 text-amber-900">
            الوضع دون اتصال يستخدم آخر كتالوج محفوظ. البيع يُحفظ كمعلّق فقط، ولا يتم خصم المخزون أو إصدار فاتورة رسمية إلا بعد المزامنة الناجحة.
          </p>
        ) : null}
        <input
          className="field mb-4"
          placeholder="امسح الباركود أو ابحث باسم الصنف / SKU"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleSearchKey}
          ref={searchRef}
          autoFocus
        />
        <label className="mb-3 flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" checked={inStockOnly} onChange={(event) => setInStockOnly(event.target.checked)} />
          المتاح فقط (إخفاء اللي خلص)
        </label>
        <p className="muted -mt-2 mb-3 text-xs">F2 للبحث · Enter بعد مسح الباركود يضيف الصنف مباشرة · Esc لمسح البحث</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {filtered.map((product) => (
            <button
              key={product.variant_id}
              onClick={() => add(product)}
              className="rounded-xl border border-slate-100 p-3 text-right hover:border-gold-400 disabled:opacity-40"
              disabled={product.stock < 1}
            >
              <b>{product.product_name}</b>
              <p className="muted mt-1 text-xs">
                {product.sku} · {product.size || "—"} · {product.color || "—"}
              </p>
              <div className="mt-2 flex justify-between text-sm">
                <strong>{money(product.price)}</strong>
                <span className="muted">المتاح: {product.stock.toLocaleString("ar-EG")}</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section id="cart" className="panel scroll-mt-4 p-5 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:self-start xl:overflow-y-auto">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-black">الفاتورة الحالية</h3>
          <button type="button" className="btn border text-sm" onClick={holdCart} disabled={!cart.length}>
            تعليق الفاتورة
          </button>
        </div>
        {heldCarts.length > 0 && (
          <div className="mb-4 rounded-xl border border-gold-400/60 bg-emerald-50 p-3">
            <b className="text-sm">فواتير معلّقة ({heldCarts.length})</b>
            <ul className="mt-2 space-y-2">
              {heldCarts.map((held) => (
                <li key={held.id} className="flex items-center justify-between gap-2 text-sm">
                  <span>
                    {held.label} · {held.lines.reduce((sum, line) => sum + line.qty, 0)} قطعة ·{" "}
                    {cairoTime(held.at)}
                  </span>
                  <span className="flex gap-2">
                    <button type="button" className="btn btn-gold text-xs" onClick={() => resumeCart(held)}>استرجاع</button>
                    <button type="button" className="text-red-600" onClick={() => deleteHeld(held.id)} aria-label="حذف الفاتورة المعلّقة">×</button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {cart.length === 0 ? (
          <div className="py-8 text-center">
            <p className="font-bold">السلة فاضية</p>
            <p className="muted mt-1 text-sm">امسح باركود الصنف، أو ابحث باسمه أو SKU في الأعلى، ثم اضغط على الصنف لإضافته.</p>
          </div>
        ) : (
          cart.map((item) => (
            <div
              key={item.variant_id}
              className="flex items-center justify-between border-b py-3"
            >
              <div>
                <b>{item.name}</b>
                <p className="muted text-sm">
                  {money(item.price)} × {item.qty.toLocaleString("ar-EG")}
                </p>
                {(() => {
                  const alternatives = variantAlternatives(catalog, item);
                  if (!alternatives.length) return null;
                  return (
                    <label className="mt-1 block text-xs">
                      <span className="muted">تغيير المقاس / اللون</span>
                      <select
                        className="field mt-1 text-xs"
                        value={item.variant_id}
                        onChange={(event) => {
                          const target = alternatives.find(
                            (option) => option.variant_id === event.target.value,
                          );
                          if (!target) return;
                          setCart((current) => switchCartVariant(current, item.variant_id, target).cart);
                        }}
                      >
                        <option value={item.variant_id}>{item.name.replace(/^.*· /, "")} (الحالي)</option>
                        {alternatives.map((option) => (
                          <option key={option.variant_id} value={option.variant_id}>
                            {[option.size, option.color].filter(Boolean).join(" / ") || "مقاس موحد"} · متاح {option.stock}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                })()}
              </div>
              <div className="flex items-center gap-2">
                <button
                  className="min-h-10 min-w-10 rounded-lg bg-slate-100 px-3 py-1 text-lg"
                  onClick={() =>
                    setCart((current) =>
                      current.map((line) =>
                        line.variant_id === item.variant_id
                          ? { ...line, qty: Math.max(1, line.qty - 1) }
                          : line,
                      ),
                    )
                  }
                  aria-label="تقليل الكمية"
                >
                  −
                </button>
                <button
                  className="min-h-10 min-w-10 rounded-lg bg-slate-100 px-3 py-1 text-lg"
                  onClick={() =>
                    setCart((current) =>
                      current.map((line) =>
                        line.variant_id === item.variant_id
                          ? { ...line, qty: Math.min(line.stock, line.qty + 1) }
                          : line,
                      ),
                    )
                  }
                  aria-label="زيادة الكمية"
                >
                  ＋
                </button>
                <button
                  className="min-h-10 min-w-8 text-xl text-red-600"
                  onClick={() =>
                    setCart((current) =>
                      current.filter((line) => line.variant_id !== item.variant_id),
                    )
                  }
                  aria-label="حذف الصنف"
                >
                  ×
                </button>
              </div>
            </div>
          ))
        )}

        <div className="mt-4 rounded-xl bg-emerald-50/60 p-3">
          <span className="text-sm font-bold">كود الخصم</span>
          <div className="mt-1 flex gap-2">
            <input
              className="field flex-1"
              value={couponCode}
              placeholder="مثال: EID10"
              disabled={coupon !== null}
              onChange={(event) => {
                setCouponCode(event.target.value);
                setCouponMessage("");
              }}
            />
            <button
              type="button"
              className="btn btn-gold"
              disabled={couponPending || coupon !== null || !couponCode.trim()}
              onClick={async () => {
                setCouponPending(true);
                if (cart.length === 0) {
                  // Answer even with nothing in the cart: the code's own reason first, so the
                  // cashier learns whether the code is wrong or the cart is simply empty.
                  const probe = await applyCoupon(couponCode, 0);
                  setCouponPending(false);
                  setCouponMessage(emptyCartCouponMessage(probe));
                  return;
                }
                const result = await applyCoupon(couponCode, afterPercent);
                setCouponPending(false);
                if (!result.ok) {
                  setCoupon(null);
                  setCouponMessage(result.error);
                  return;
                }
                if (result.discount <= 0) {
                  setCoupon(null);
                  setCouponMessage("الكود مش بيخصم حاجة على الطلب ده.");
                  return;
                }
                setCoupon({ code: result.code, discount: result.discount });
                setCouponMessage("تم تطبيق الكود: خصم " + money(result.discount));
              }}
            >
              {couponPending ? "جارٍ…" : "تطبيق"}
            </button>
            {coupon ? (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setCoupon(null);
                  setCouponCode("");
                  setCouponMessage("");
                }}
              >
                إزالة
              </button>
            ) : null}
          </div>
          {couponMessage ? <p className="mt-1 text-xs text-amber-900">{couponMessage}</p> : null}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="text-sm">
            الخصم المسموح حتى {maxDiscount}%
            <input
              className="field mt-1"
              type="number"
              min="0"
              max={maxDiscount}
              step="0.5"
              value={discount}
              disabled={maxDiscount === 0}
              onChange={(event) => {
                const value = Number(event.target.value);
                setDiscount(
                  Number.isFinite(value)
                    ? Math.min(maxDiscount, Math.max(0, value))
                    : 0,
                );
                // The coupon was priced against the old subtotal, so it has to be applied again.
                setCoupon(null);
                setCouponMessage("الخصم اتغير، طبّق الكود تاني.");
              }}
            />
          </label>
          <label className="text-sm">
            طريقة الدفع الأولى
            <select
              className="field mt-1"
              value={method}
              onChange={(event) => setMethod(event.target.value as PaymentMethod)}
            >
              {Object.entries(paymentLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="mt-3 block text-sm">
          المبلغ المدفوع بالطريقة الأولى
          <input
            className="field mt-1"
            type="number"
            min="0"
            step="0.01"
            value={paid}
            onChange={(event) => setPaid(event.target.value)}
            placeholder={total.toFixed(2)}
          />
        </label>

        {method === "store_credit" || secondMethod === "store_credit" ? (
          <p className="mt-2 rounded-xl bg-amber-50 p-3 text-xs font-bold text-amber-900">
            رصيد المتجر لازم يكون على رقم عميل، والرصيد المتاح لازم يغطي المبلغ. اكتب رقم العميل تحت في التفاصيل.
          </p>
        ) : null}

        <details className="mt-3 rounded-xl border border-slate-200 p-3" open={Boolean(cart.length) && total - paidValue > 0.004}>
          <summary className="cursor-pointer text-sm font-bold">تفاصيل إضافية: دفع بطريقة ثانية، بيانات العميل، مرجع التحويل</summary>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="text-sm">
            طريقة الدفع الثانية
            <select
              className="field mt-1"
              value={secondMethod}
              onChange={(event) => setSecondMethod(event.target.value as PaymentMethod)}
            >
              {Object.entries(paymentLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            المبلغ بالطريقة الثانية
            <input
              className="field mt-1"
              type="number"
              min="0"
              step="0.01"
              value={secondPaid}
              onChange={(event) => setSecondPaid(event.target.value)}
              placeholder="0.00"
            />
          </label>
        </div>

        <label className="mt-3 block text-sm">
          رقم العميل (مطلوب عند وجود باقي)
          <input
            className="field mt-1"
            value={customer}
            onChange={(event) => setCustomer(event.target.value)}
            onBlur={async () => {
              if (customerName.trim() || customer.trim().length < 6 || !navigator.onLine) return;
              try {
                const found = await lookupCustomerByPhone(customer);
                if (found) {
                  if (found.name) setCustomerName(found.name);
                  setPointsBalance(found.points);
                }
              } catch {
                /* lookup is optional */
              }
            }}
            placeholder="01xxxxxxxxx"
          />
        </label>
        <label className="mt-3 block text-sm">
          اسم العميل (اختياري، يتحفظ مع رقمه)
          <input
            className="field mt-1"
            value={customerName}
            onChange={(event) => setCustomerName(event.target.value)}
            placeholder="الاسم"
            maxLength={120}
          />
        </label>

        {pointValue > 0 ? (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-sm font-bold">
              نقاط العميل:{" "}
              {pointsBalance === null
                ? "اكتب رقم العميل واطلع من الحقل"
                : arabicDigits(String(pointsBalance)) + " نقطة"}
              {" · "}
              قيمة النقطة {money(pointValue)}
            </p>
            <label className="mt-2 block text-sm">
              استخدام نقاط (بالعدد)
              <input
                className="field mt-1"
                type="number"
                min="0"
                step="1"
                value={pointsInput}
                onChange={(event) => setPointsInput(event.target.value)}
                placeholder="0"
              />
            </label>
            {pointsUsed > 0 ? (
              <p className="muted mt-1 text-xs">
                {arabicDigits(String(pointsUsed))} نقطة = {money(pointsMoney)}، وأقصى ما يمكن استخدامه الآن{" "}
                {arabicDigits(String(maxPoints))} نقطة.
              </p>
            ) : null}
          </div>
        ) : null}

        <label className="mt-3 block text-sm">
          مرجع التحويل / الفيزا
          <input
            className="field mt-1"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
        </label>

        </details>

        {message && (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm">{message}</p>
        )}
        <div className="mt-4 xl:sticky xl:bottom-0 xl:-mx-5 xl:-mb-5 xl:bg-white xl:px-5 xl:pb-5 xl:pt-2 xl:shadow-[0_-8px_16px_rgba(7,56,36,.08)]">
        <div className="space-y-1 rounded-xl bg-emerald-50 p-3 xl:space-y-0.5 xl:p-2">
          <div className="flex justify-between">
            <span>قبل الخصم</span>
            <b>{money(subtotal)}</b>
          </div>
          {couponDiscount > 0 ? (
            <div className="flex justify-between text-sm">
              <span>خصم كود {coupon?.code}</span>
              <b>{money(couponDiscount)}</b>
            </div>
          ) : null}
          <div className="flex justify-between">
            <span>الإجمالي بعد الخصم</span>
            <b className="text-xl text-emerald-950">{money(total)}</b>
          </div>
          {pointsMoney > 0 ? (
            <div className="flex justify-between text-sm">
              <span>مدفوع بالنقاط ({arabicDigits(String(pointsUsed))} نقطة)</span>
              <b>{money(pointsMoney)}</b>
            </div>
          ) : null}
          <div className="flex justify-between text-sm">
            <span>إجمالي المدفوع</span>
            <b>{money(paidValue)}</b>
          </div>
          <div className="flex justify-between text-sm">
            <span>المتبقي</span>
            <b>{money(Math.max(0, total - paidValue - pointsMoney))}</b>
          </div>
        </div>

        <label className="mt-2 flex items-center gap-2 text-sm xl:text-xs">
          <input type="checkbox" checked={autoPrint} onChange={(event) => toggleAutoPrint(event.target.checked)} />
          طباعة الإيصال تلقائيًا بعد كل عملية بيع
        </label>
        {lastSaleId && (
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary text-sm" onClick={() => printReceipt(lastSaleId)}>
              إعادة طباعة آخر إيصال
            </button>
            <a className="btn border text-sm" href={"/invoices/" + lastSaleId} target="_blank" rel="noreferrer">
              فتح الفاتورة
            </a>
          </div>
        )}
        {printFrameSrc && (
          <iframe title="receipt-print" src={printFrameSrc} className="pointer-events-none absolute h-0 w-0 border-0" aria-hidden="true" />
        )}

        <button
          disabled={busy || !cart.length}
          onClick={finish}
          className="btn btn-primary mt-2 w-full disabled:opacity-50"
        >
          {busy ? "جارٍ الحفظ…" : "اعتماد البيع وإصدار الفاتورة"}
        </button>
        <p className="muted mt-3 text-xs xl:hidden">
          يلزم الاتصال بالخادم لاعتماد البيع والتحقق من المخزون ومنع تكرار الفاتورة.
        </p>
        </div>
      </section>
      {cart.length > 0 && !cartInView ? (
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-emerald-200 bg-white/95 px-4 py-3 shadow-[0_-6px_20px_rgba(7,56,36,.12)] xl:hidden">
        <div>
          <div className="text-xs text-slate-600">{cart.reduce((n, l) => n + l.qty, 0).toLocaleString("ar-EG")} قطعة في الفاتورة</div>
          <div className="text-lg font-black text-emerald-950">{money(total)}</div>
        </div>
        <a href="#cart" className="btn btn-primary text-sm">فتح الفاتورة والدفع</a>
      </div>
      ) : null}
    </main>
  );
}
