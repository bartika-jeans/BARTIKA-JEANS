import Image from "next/image";
import { cairoDateTime } from "@/lib/cairo-time";
import { money } from "@/lib/money";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { mapsHref } from "@/lib/storefront/social";
import Link from "next/link";
import { PrintButton, ThermalRasterTarget } from "./print-button";
import { CancelSaleForm } from "./cancel-sale-form";
import { QRCodeSVG } from "qrcode.react";
import { BRAND_LOGO_URL, BRAND_TRADEMARK, storeAddress } from "@/lib/brand";
import { exchangePolicyText, parseReceiptConfig, publicUrl, STORE_MAP_URL } from "@/lib/receipt-config";
import { itemCode } from "@/lib/item-code";
import { invoiceTitle } from "@/lib/invoice-title";
import { mergeInvoicePayments, splitLayawayDeposits } from "@/lib/invoice-payments";
import { paymentMethodLabel } from "@/lib/payment-labels";
import { buildInvoiceTotals } from "@/lib/invoice-totals";


export default async function InvoiceDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, user, profile } = await requireUser();

  const { data: sale, error: saleError } = await supabase
    .from("sales")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (saleError) throw new Error("تعذر تحميل الفاتورة: " + saleError.message);
  if (!sale) notFound();

  const [
    { data: items, error: itemsError },
    { data: payments, error: paymentsError },
    { data: storeSettings, error: storeSettingsError },
  ] = await Promise.all([
    supabase
      .from("sale_items")
      .select(
        "product_name_snapshot,barcode_snapshot,variant_id,quantity,unit_price,line_total,discount_amount",
      )
      .eq("sale_id", id),
    supabase
      .from("payments")
      .select("method,amount,reference,layaway_id")
      .eq("sale_id", id),
    supabase
      .from("store_settings")
      .select("store_name,store_name_ar,phone,address,logo_url,exchange_days")
      .eq("id", 1)
      .maybeSingle(),
  ]);

  if (itemsError || paymentsError || storeSettingsError) {
    throw new Error(
      "تعذر تحميل تفاصيل الفاتورة: " +
        (itemsError?.message || paymentsError?.message || storeSettingsError?.message),
    );
  }

  // The code column prints the model's own code (product SKU), so read it through the variant.
  // Two plain reads instead of a nested select: a missing embed must never break the invoice.
  const variantIds = Array.from(new Set((items || []).map((item) => item.variant_id).filter(Boolean)));
  const { data: variantRows } = variantIds.length
    ? await supabase.from("product_variants").select("id,barcode,product_id,size,color").in("id", variantIds)
    : { data: [] as { id: string; barcode: string; product_id: string; size: string | null; color: string | null }[] };
  const productIds = Array.from(new Set((variantRows || []).map((row) => row.product_id)));
  const { data: productRows } = productIds.length
    ? await supabase.from("products").select("id,sku").in("id", productIds)
    : { data: [] as { id: string; sku: string | null }[] };
  const variantById = new Map((variantRows || []).map((row) => [row.id, row]));
  const skuByProduct = new Map((productRows || []).map((row) => [row.id, row.sku]));
  // Size and colour come from the variant that was actually sold, not from the product.
  const variantOfItem = (item: { variant_id: string | null }) => {
    const variant = item.variant_id ? variantById.get(item.variant_id) : undefined;
    return { size: (variant?.size || "").trim(), color: (variant?.color || "").trim() };
  };
  const sizeColorOfItem = (item: { variant_id: string | null }) => {
    const { size, color } = variantOfItem(item);
    return [size, color].filter(Boolean).join(" · ");
  };
  const codeForItem = (item: { variant_id: string | null; barcode_snapshot: string | null }) => {
    const variant = item.variant_id ? variantById.get(item.variant_id) : undefined;
    return itemCode({
      sku: variant ? skuByProduct.get(variant.product_id) : null,
      barcode: variant?.barcode,
      snapshot: item.barcode_snapshot,
    });
  };

  const [{ data: onlinePayments, error: onlinePaymentsError }, { data: onlineRefunds, error: onlineRefundsError }] = sale.source_online_order_id
    ? await Promise.all([
        supabase
          .from("online_order_payments")
          .select("payment_method,amount,reference,created_at")
          .eq("order_id", sale.source_online_order_id)
          .order("created_at", { ascending: true }),
        supabase
          .from("online_order_refunds")
          .select("payment_method,amount,reference,created_at")
          .eq("order_id", sale.source_online_order_id)
          .order("created_at", { ascending: true }),
      ])
    : [{ data: [], error: null }, { data: [], error: null }];

  if (onlinePaymentsError || onlineRefundsError) {
    throw new Error(
      "تعذر تحميل سجل تحصيل/رد الطلب: " +
        (onlinePaymentsError?.message || onlineRefundsError?.message),
    );
  }
  // The invoice title follows the sale type: cashier sale, delivery, or order-and-pickup.
  const { data: orderRow } = sale.source_online_order_id
    ? await supabase
        .from("online_orders")
        .select("delivery_method")
        .eq("id", sale.source_online_order_id)
        .maybeSingle()
    : { data: null };
  const title = invoiceTitle({
    fromOnlineOrder: Boolean(sale.source_online_order_id),
    deliveryMethod: orderRow?.delivery_method,
  });

  // Separate, tolerant reads: a missing column/permission must never break the invoice.
  // Fulfilling an order copies its payments into the sale ledger, so print each payment once.
  const { depositTotal, others: paidNow } = splitLayawayDeposits(payments || []);
  const paymentLines = mergeInvoicePayments(
    paidNow.map((payment) => ({
      method: String(payment.method),
      amount: Number(payment.amount) || 0,
      reference: payment.reference,
    })),
    (onlinePayments || []).map((payment) => ({
      method: String(payment.payment_method),
      amount: Number(payment.amount) || 0,
      reference: payment.reference,
    })),
  );
  const { data: cfgRow } = await supabase.from("store_settings").select("receipt_config,maps_url,maps_lat,maps_lng,address").eq("id", 1).maybeSingle();
  const cfg = parseReceiptConfig(cfgRow?.receipt_config);
  // The shop-wide map link in settings wins over the older receipt-level one.
  const mapUrl = mapsHref(cfgRow as Parameters<typeof mapsHref>[0]) || cfg.location_url;
  const { data: customerRow } = sale.customer_id
    ? await supabase.from("customers").select("name,phone").eq("id", sale.customer_id).maybeSingle()
    : { data: null };
  const { data: sellerRow } = await supabase.from("profiles").select("full_name").eq("id", sale.seller_id).maybeSingle();
  // The cancellation record is admin-only in the database; a seller sees the invoice marked
  // «ملغاة» without the reason, which is all the paper needs.
  const { data: cancellation } = await supabase
    .from("sale_cancellations")
    .select("reason,cancelled_at,refund_amount,refund_method,crossed_closed_day,cancelled_by")
    .eq("sale_id", id)
    .maybeSingle();
  const { data: cancelledByRow } = cancellation?.cancelled_by
    ? await supabase.from("profiles").select("full_name").eq("id", cancellation.cancelled_by).maybeSingle()
    : { data: null };
  const isAdmin = profile?.role === "admin";
  const canReturn = profile?.role === "admin" || profile?.role === "seller";
  const storeName = storeSettings?.store_name || "BARTIKA JEANS";
  const storeNameAr = storeSettings?.store_name_ar || "بارتيكا جينز";
  const logoUrl = BRAND_LOGO_URL;

  // Data for the English thermal receipt (printed as an image; see PrintButton).
  // The QR markups are read from the DOM at print time (ids below).
  const thermalReceipt = {
    local_number: String(sale.invoice_number),
    created_at: String(sale.created_at),
    lines: (items || []).map((item) => ({
      name: String(item.product_name_snapshot || ""),
      size: variantOfItem(item).size,
      color: variantOfItem(item).color,
      code: codeForItem(item),
      qty: Number(item.quantity) || 0,
      price: Number(item.unit_price) || 0,
      discount: Number(item.discount_amount) || 0,
    })),
    payments: [
      // A layaway's deposits were taken before this invoice existed; the paper says so.
      ...(depositTotal > 0
        ? [{ method: "cash", amount: depositTotal, reference: "محصّلة مقدماً" }]
        : []),
      ...paymentLines.map((p) => ({ method: p.method, amount: p.amount, reference: p.reference || "" })),
      ...(onlineRefunds || []).map((r) => ({ method: String(r.payment_method), amount: Number(r.amount) || 0, reference: r.reference || "", refund: true })),
    ],
    subtotal: Number(sale.subtotal) || 0,
    discount_amount: Number(sale.discount_amount) || 0,
    coupon_code: sale.coupon_code ? String(sale.coupon_code) : "",
    coupon_discount: Number(sale.coupon_discount) || 0,
    total: Number(sale.total) || 0,
    paid: Number(sale.paid) || 0,
    due: Number(sale.due) || 0,
    customer_name: customerRow?.name || "",
    customer_phone: customerRow?.phone || "",
  };
  const thermalStore = {
    store_name: storeName,
    store_name_ar: storeNameAr,
    phone: storeSettings?.phone || "",
    address: storeAddress(storeSettings?.address),
    exchange_days: Number(storeSettings?.exchange_days ?? 3),
    receipt_config: cfg as unknown as Record<string, unknown>,
  };
  const thermalOpts = {
    temporary: false,
    title,
    seller: (sellerRow?.full_name || profile?.full_name || "").trim(),
    shipping_amount: Number(sale.shipping_amount || 0),
    status: String(sale.status || ""),
  };

  return (
    <Shell user={user.email || ""} role={profile?.role || "seller"}>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-2xl font-black">
          فاتورة رقم {sale.invoice_number}
        </h2>
        <PrintButton receipt={thermalReceipt} store={thermalStore} opts={thermalOpts} />
      </div>

      {cancellation ? (
        <div className="panel mb-4 border border-red-300 bg-red-50 p-4 text-sm text-red-900">
          <p className="text-lg font-black">فاتورة ملغية — رقم {sale.invoice_number}</p>
          <p className="mt-1">السبب: {cancellation.reason}</p>
          <p className="mt-1">
            أُلغيت {cairoDateTime(cancellation.cancelled_at)}
            {cancelledByRow?.full_name ? ` · ${cancelledByRow.full_name}` : ""}
          </p>
          {Number(cancellation.refund_amount) > 0 ? (
            <p className="mt-1">
              المبلغ المردود: {money(Number(cancellation.refund_amount))}
              {cancellation.refund_method ? ` · ${paymentMethodLabel(String(cancellation.refund_method))}` : ""}
            </p>
          ) : null}
          {cancellation.crossed_closed_day ? (
            <p className="mt-1">الإلغاء تم بعد إغلاق وردية البيع، وسُجل الاسترداد على الوردية الحالية.</p>
          ) : null}
        </div>
      ) : (
        <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
          {canReturn ? (
            <Link className="btn btn-gold" href={`/exchanges?invoice=${sale.invoice_number}`}>
              استرجاع أو استبدال
            </Link>
          ) : null}
          {isAdmin ? (
            <CancelSaleForm saleId={sale.id} invoiceNumber={sale.invoice_number} paid={Number(sale.paid) || 0} />
          ) : null}
        </div>
      )}

      <article className="invoice-paper panel mx-auto max-w-3xl p-6 print:max-w-none print:border-0 print:shadow-none">
        <header className="mb-6 flex items-center justify-between border-b-2 border-gold-400 pb-5">
          <div>
            <h1 className="text-2xl font-black text-emerald-950">
              {storeNameAr}
            </h1>
            {cfg.show_store_name ? (
              <div className="receipt-brand-lockup mt-1 flex items-center gap-2" dir="ltr">
                <Image
                  src="/favicon-monogram.png"
                  alt="أيقونة علامة بَرْتيكا"
                  width={22}
                  height={22}
                  className="h-[22px] w-[22px] rounded object-contain"
                  unoptimized
                />
                <span className="text-sm font-black tracking-wide text-gold-600">{BRAND_TRADEMARK}</span>
              </div>
            ) : null}
            <p className="text-sm text-gold-500">{title}</p>
            {cfg.show_store_phone && storeSettings?.phone ? (
              <p className="mt-1 text-xs text-slate-500" dir="ltr">
                {storeSettings.phone}
              </p>
            ) : null}
            {cfg.show_store_address ? (
              <p className="receipt-address mt-1 text-xs text-slate-600">
                {storeAddress(storeSettings?.address)}
              </p>
            ) : null}
          </div>
          {cfg.show_logo ? <Image
            src={logoUrl}
            alt={`شعار ${storeName}`}
            width={80}
            height={80}
            className="h-20 w-20 rounded-lg object-contain"
            unoptimized
          /> : null}
        </header>

        <div className="invoice-box mb-5 grid grid-cols-2 gap-3 text-sm">
          <p>
            رقم الفاتورة: <b>{sale.invoice_number}</b>
          </p>
          <p>
            التاريخ: <b>{cairoDateTime(sale.created_at)}</b>
          </p>
          <p>
            الحالة:{" "}
            <b className={sale.status === "void" ? "text-red-700" : ""}>
              {sale.status === "void" ? "ملغية" : "معتمدة"}
            </b>
          </p>
          <p>
            المدفوع: <b>{money(Number(sale.paid))}</b>
          </p>
          {cfg.show_customer && customerRow ? (
            <p>
              العميل: <b>{customerRow.name}</b>
              {customerRow.phone ? <span dir="ltr"> · {customerRow.phone}</span> : null}
            </p>
          ) : null}
          {cfg.show_seller && sellerRow?.full_name ? (
            <p>
              البائع: <b>{sellerRow.full_name}</b>
            </p>
          ) : null}
        </div>

        <div className="thermal-items" aria-label="تفاصيل أصناف الفاتورة">
          {(items || []).map((item, index) => (
            <div className="thermal-item" key={"thermal-" + index}>
              <div className="thermal-item-name">{item.product_name_snapshot}</div>
              {sizeColorOfItem(item) ? (
                <div className="thermal-item-variant">{sizeColorOfItem(item)}</div>
              ) : null}
              <div className="thermal-item-meta">
                <span>الكمية: {item.quantity} × {money(Number(item.unit_price))}</span>
                <strong>{money(Number(item.line_total) - Number(item.discount_amount))}</strong>
              </div>
              {Number(item.discount_amount) > 0 ? (
                <small className="thermal-item-discount">خصم الصنف: {money(Number(item.discount_amount))}</small>
              ) : null}
            </div>
          ))}
        </div>

        <table className="invoice-items-table">
          <colgroup>
            {cfg.show_barcode_column ? <col style={{ width: "34%" }} /> : <col style={{ width: "46%" }} />}
            {cfg.show_barcode_column ? <col style={{ width: "14%" }} /> : null}
            <col style={{ width: "10%" }} />
            <col style={{ width: "20%" }} />
            <col style={{ width: "22%" }} />
          </colgroup>
          <thead>
            <tr>
              <th>الصنف</th>
              {cfg.show_barcode_column ? <th className="thermal-hide">الباركود</th> : null}
              <th>العدد</th>
              <th>السعر</th>
              <th>الإجمالي</th>
            </tr>
          </thead>
          <tbody>
            {(items || []).map((item, index) => (
              <tr key={index}>
                <td>
                  {item.product_name_snapshot}
                  {sizeColorOfItem(item) ? (
                    <div className="invoice-item-variant">{sizeColorOfItem(item)}</div>
                  ) : null}
                </td>
                {cfg.show_barcode_column ? <td className="thermal-hide">{codeForItem(item)}</td> : null}
                <td>{item.quantity}</td>
                <td>{money(Number(item.unit_price))}</td>
                <td>
                  {money(Number(item.line_total) - Number(item.discount_amount))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="invoice-box mt-5 mr-auto max-w-xs space-y-2 text-sm">
          {buildInvoiceTotals(sale, { showDiscount: cfg.show_discount }).map((row) => (
            <p
              key={row.key}
              className={row.key === "net" ? "flex justify-between border-t pt-2 text-lg" : "flex justify-between"}
            >
              <span>{row.label}</span>
              <b>{money(row.amount)}</b>
            </p>
          ))}
          <p className="flex justify-between">
            <span>المدفوع</span>
            <b>{money(Number(sale.paid))}</b>
          </p>
          <p className="flex justify-between">
            <span>المتبقي</span>
            <b>{money(Number(sale.due))}</b>
          </p>
        </div>

        <div className="mt-6 border-t pt-4 text-xs text-slate-500">
          {cfg.show_exchange_policy && exchangePolicyText(Number(storeSettings?.exchange_days ?? 3)) ? (
            <p>{exchangePolicyText(Number(storeSettings?.exchange_days ?? 3))}</p>
          ) : null}
          {cfg.extra_note ? <p className="mt-2">{cfg.extra_note}</p> : null}
          <p className="mt-2">{cfg.footer_text || `شكرًا لزيارتكم ${storeName}`}</p>
          {cfg.show_qr ? <div className="mt-4 flex items-center justify-center gap-3">
            <span id="invoice-qr-links" className="inline-block">
              <QRCodeSVG value={publicUrl("/links")} size={84} level="H" marginSize={3} />
            </span>
            <p className="max-w-32 text-xs leading-5">امسح الكود لمتابعة BARTIKA على منصات التواصل والمتجر</p>
          </div> : null}
          {cfg.show_location_qr ? <div className="mt-4 flex items-center justify-center gap-3">
            <span id="invoice-qr-map" className="inline-block">
              <QRCodeSVG value={mapUrl || STORE_MAP_URL} size={84} level="H" marginSize={3} />
            </span>
            <p className="max-w-32 text-xs leading-5">امسح الكود لفتح موقع المحل على الخريطة</p>
          </div> : null}
        </div>

        <div className={cfg.show_payment_methods ? "invoice-box mt-5" : "invoice-box mt-5 print:hidden"}>
          <b className="text-sm">وسائل الدفع</b>
          {depositTotal > 0 ? (
            <p className="muted text-sm">
              محصّلة مقدماً — {money(depositTotal)}
            </p>
          ) : null}
          {paymentLines.map((payment, index) => (
            <p key={"pay-" + index} className="muted text-sm">
              {paymentMethodLabel(payment.method)}
              {" — "}{money(Number(payment.amount))}
              {payment.reference ? ` · ${payment.reference}` : ""}
              {payment.source === "order" ? <span className="muted"> · طلب إلكتروني</span> : null}
            </p>
          ))}
          {(onlineRefunds || []).map((refund, index) => (
            <p key={"refund-" + index} className="muted text-sm text-red-700">
              رد {paymentMethodLabel(refund.payment_method)}
              {" — −"}{money(Number(refund.amount))}
              {refund.reference ? ` · ${refund.reference}` : ""}
            </p>
          ))}
        </div>
      </article>

      <ThermalRasterTarget />

      <style>{`
        .thermal-items { display: none; }
        #thermal-raster { display: none; }
        /* Bordered invoice: visible cell borders and a box around every section. */
        .invoice-items-table { width: 100%; table-layout: fixed; border: 1px solid #cfe0d5; border-radius: 10px; overflow: hidden; }
        .invoice-items-table th, .invoice-items-table td { border: 1px solid #cfe0d5; white-space: normal; overflow-wrap: anywhere; word-break: normal; vertical-align: middle; padding: 8px 6px; }
        .invoice-items-table th { background: #fff; border-bottom: 1.5px solid #0f3d28; }
        .invoice-box { border: 1px solid #cfe0d5; border-radius: 10px; padding: 10px 12px; }
        @media (max-width: 640px) {
          .invoice-paper { padding: 12px !important; }
          .invoice-items-table { font-size: 11px; }
          .invoice-item-variant { font-size: 10px; color: #444; margin-top: 1px; }
          .thermal-item-variant { font-size: 10px; color: #333; }
          .invoice-items-table th, .invoice-items-table td { padding: 5px 3px; }
          .invoice-box { padding: 8px 9px; }
        }
        @media print {
          html, body { background: #fff !important; }
          .invoice-box { border: 1px solid #000 !important; }
          .invoice-items-table, .invoice-items-table th, .invoice-items-table td { border-color: #000 !important; }
          .invoice-items-table th { background: #fff !important; border-bottom: 1.5px solid #000 !important; }
          body * { visibility: hidden; }
          .invoice-paper,
          .invoice-paper * { visibility: visible; }
          .invoice-paper { position: absolute; inset: 0 auto auto 0; box-shadow: none !important; border: 0 !important; border-radius: 0 !important; color: #000; }
          body[data-print="t80"] .invoice-paper {
            margin: 0;
            font-size: 11px;
            line-height: 1.45;
            padding: 3mm;
            direction: rtl;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          body[data-print="t80"] .invoice-paper { width: 80mm; max-width: 80mm; }
          body[data-print="t80"] .invoice-paper header { flex-direction: column-reverse; align-items: center; text-align: center; gap: 4px; margin-bottom: 6px; padding-bottom: 6px; }
          body[data-print="t80"] .invoice-paper header img { width: 48px; height: 48px; }
          body[data-print="t80"] .invoice-paper h1 { font-size: 15px; }
          body[data-print="t80"] .invoice-paper .receipt-address {
            max-width: 100%;
            margin-top: 3px;
            font-size: 9px;
            line-height: 1.4;
            white-space: normal;
            overflow-wrap: anywhere;
            word-break: normal;
          }
          body[data-print="t80"] .invoice-paper .tracking-wide { font-size: 11px; letter-spacing: .04em; }
          body[data-print="t80"] .invoice-paper .receipt-brand-lockup img { width: 18px; height: 18px; }
          body[data-print="t80"] .invoice-paper .grid { grid-template-columns: 1fr; gap: 2px; margin-bottom: 6px; }
          body[data-print="t80"] .invoice-paper .thermal-hide { display: none !important; }
          body[data-print="t80"] .invoice-paper th,
          body[data-print="t80"] .invoice-paper td { padding: 2px 1px; white-space: normal; font-size: inherit; border-bottom: 1px dashed #000; color: #000; }
          body[data-print="t80"] .invoice-paper .max-w-xs { max-width: none; margin: 6px 0 0; }
          body[data-print="t80"] .invoice-paper .text-lg { font-size: 14px; }
          body[data-print="t80"] .invoice-paper .text-slate-500,
          body[data-print="t80"] .invoice-paper .text-gold-500 { color: #000; }
          aside,
          .app-shell-header,
          nav,
          .print\\:hidden { display: none !important; }
          main { padding: 0 !important; }
          body[data-print="t80"] .invoice-paper { display: none !important; }
          body[data-print="t80"] #thermal-raster,
          body[data-print="t80"] #thermal-raster * { visibility: visible; }
          body[data-print="t80"] #thermal-raster {
            display: block !important;
            position: absolute;
            inset: 0 auto auto 0;
            box-sizing: border-box;
            margin: 0;
            padding: 3mm 1mm 3mm 3mm;
            background: #fff;
          }
          /* Fill the page the driver reports (about 70mm printable on 80mm paper). A fixed 80mm box made Chromium shrink the whole print to ~87%. 3mm left pad keeps text out of the clipped edge. */
          body[data-print="t80"] #thermal-raster { width: 100%; }
          body[data-print="t80"] .invoice-items-table { display: none !important; }
          body[data-print="t80"] .thermal-items { display: block !important; width: 100%; }
          body[data-print="t80"] .invoice-paper { box-sizing: border-box !important; overflow: visible !important; }
          body[data-print="t80"] .thermal-item {
            width: 100%;
            padding: 5px 0;
            border-bottom: 1px dashed #000;
            break-inside: avoid;
            page-break-inside: avoid;
          }
          body[data-print="t80"] .thermal-item-name {
            font-weight: 700;
            white-space: normal;
            overflow-wrap: anywhere;
            word-break: normal;
          }
          body[data-print="t80"] .thermal-item-meta {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            gap: 6px;
            margin-top: 3px;
            font-size: 10px;
          }
          body[data-print="t80"] .thermal-item-meta span {
            min-width: 0;
            flex: 1;
            overflow-wrap: anywhere;
          }
          body[data-print="t80"] .thermal-item-meta strong { flex-shrink: 0; white-space: nowrap; }
          body[data-print="t80"] .thermal-item-discount { display: block; margin-top: 2px; }
          body[data-print="t80"] .invoice-paper p { overflow-wrap: anywhere; }
          body[data-print="t80"] .invoice-paper .space-y-2 > * { gap: 8px; }
          body[data-print="t80"] .invoice-paper .border-t.pt-2 { margin-top: 5px; padding-top: 5px; }
        }
      `}</style>
    </Shell>
  );
}
