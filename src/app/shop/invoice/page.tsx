import Image from "next/image";
import { cairoDate, cairoDateTime } from "@/lib/cairo-time";
import { money } from "@/lib/money";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BRAND_LOGO_URL, BRAND_TRADEMARK, storeAddress } from "@/lib/brand";
import { PrintInvoiceButton } from "./print-button";
import { invoiceTitle } from "@/lib/invoice-title";

export const dynamic = "force-dynamic";

type Item = {
  name: string;
  code?: string | null;
  size?: string | null;
  color?: string | null;
  quantity: number;
  unit_price: number;
  line_total: number;
  discount?: number;
};

type Pay = { method: string; amount: number; at: string };

type Invoice = {
  number: number;
  subtotal: number;
  discount: number;
  shipping: number;
  total: number;
  paid: number;
  due: number;
  issued_at: string;
  items: Item[];
};

type OrderInvoice = {
  order_number: number;
  customer_name: string;
  customer_phone: string;
  status: string;
  created_at: string;
  delivery_method: string;
  subtotal: number;
  shipping: number;
  total: number;
  paid: number;
  due: number;
  items: Item[];
  payments: Pay[];
  invoice: Invoice | null;
};


const methodLabel = (method: string) =>
  method === "cash" ? "كاش" : method === "instapay" ? "InstaPay" : method === "visa" ? "Visa" : method;

const statusLabel = (status: string) =>
  status === "pending"
    ? "بانتظار المراجعة"
    : status === "confirmed"
      ? "تم التأكيد"
      : status === "fulfilled"
        ? "تم التسليم"
        : "ملغي";

export default async function ShopInvoice({
  searchParams,
}: {
  searchParams: Promise<{ order?: string; key?: string }>;
}) {
  const params = await searchParams;
  const orderNumber = params.order && /^\d+$/.test(params.order) ? Number(params.order) : null;
  const key =
    params.key && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.key) ? params.key : null;
  if (!orderNumber || !key) notFound();

  const supabase = await createClient();
  // The address on paper comes from Settings; the brand address only stands in when the field is
  // empty, so the customer never gets a blank line where the shop address belongs.
  const { data: shop } = await supabase.from("store_settings").select("address").eq("id", 1).maybeSingle();
  const shopAddress = storeAddress(shop?.address);
  const { data, error } = await supabase.rpc("get_public_order_invoice", {
    p_order_number: orderNumber,
    p_key: key,
  });
  if (error || !data) notFound();

  const order = data as unknown as OrderInvoice;
  const invoice = order.invoice;
  // The sale keeps the price; the order keeps the size and colour the customer picked.
  const title = invoiceTitle({
    fromOnlineOrder: true,
    deliveryMethod: order.delivery_method,
  });
  const lines = (invoice ? invoice.items : order.items).map((item, index) => {
    const source = order.items[index];
    return {
      ...item,
      size: item.size ?? source?.size ?? null,
      color: item.color ?? source?.color ?? null,
    };
  });

  return (
    <main className="min-h-screen bg-slate-100 px-3 py-6 print:bg-white print:p-0">
      <style>{`@media print{@page{margin:10mm}.invoice-sheet{box-shadow:none !important;border:0 !important}.shop-items-table,.shop-items-table th,.shop-items-table td{border-color:#000 !important}.shop-items-table th{background:#fff !important;border-bottom:1.5px solid #000 !important}.shop-box{border:1px solid #000 !important}}
        .shop-items-table{table-layout:fixed;border:1px solid #cfe0d5;border-radius:10px;overflow:hidden}
        .shop-items-table th,.shop-items-table td{border:1px solid #cfe0d5;white-space:normal;overflow-wrap:anywhere;padding:8px 6px;vertical-align:middle}
        .shop-items-table th{background:#fff;border-bottom:1.5px solid #0f3d28}
        .shop-box{border:1px solid #cfe0d5;border-radius:10px;padding:10px 12px}
        @media (max-width:640px){
          .shop-items-table{font-size:11px}
          .shop-items-table th,.shop-items-table td{padding:5px 3px}
          .shop-box{padding:8px 9px}
        }`}</style>
      <div className="mx-auto max-w-3xl">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <a href="/shop" className="text-sm font-bold text-emerald-900 underline">
            العودة إلى المتجر
          </a>
          <PrintInvoiceButton />
        </div>

        <article className="invoice-sheet rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <Image src={BRAND_LOGO_URL} alt="BARTIKA JEANS" width={64} height={64} className="h-16 w-16 object-contain" unoptimized />
              <div>
                <p className="text-lg font-black tracking-wider text-emerald-900">{BRAND_TRADEMARK}</p>
                <p className="text-xs text-slate-500">{shopAddress}</p>
              </div>
            </div>
            <div className="text-left">
              <p className="text-sm font-bold text-slate-700">
                {invoice ? `${title} رقم ${invoice.number}` : `طلب رقم ${order.order_number}`}
              </p>
              <p className="text-xs text-slate-500">
                {cairoDateTime(invoice ? invoice.issued_at : order.created_at)}
              </p>
              <p className="mt-1 text-xs text-slate-500">{statusLabel(order.status)}</p>
            </div>
          </header>

          <div className="shop-box mt-4 grid gap-1 text-sm sm:grid-cols-2">
            <p>
              العميل: <b>{order.customer_name}</b>
            </p>
            <p dir="ltr" className="sm:text-left">
              {order.customer_phone}
            </p>
            <p>{order.delivery_method === "delivery" ? "توصيل" : "استلام من الفرع"}</p>
          </div>

          <table className="mt-4 w-full text-sm shop-items-table">
            <colgroup>
              <col style={{ width: "34%" }} />
              <col style={{ width: "14%" }} />
              <col style={{ width: "16%" }} />
              <col style={{ width: "10%" }} />
              <col style={{ width: "13%" }} />
              <col style={{ width: "13%" }} />
            </colgroup>
            <thead>
              <tr className="border-b border-slate-200 text-right">
                <th className="py-2">الصنف</th>
                <th className="py-2">الكود</th>
                <th className="py-2">المقاس / اللون</th>
                <th className="py-2">العدد</th>
                <th className="py-2">السعر</th>
                <th className="py-2">الإجمالي</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((item, index) => (
                <tr key={index} className="border-b border-dashed border-slate-200">
                  <td className="py-2">{item.name}</td>
                  <td className="py-2">{item.code || "—"}</td>
                  <td className="py-2">
                    {item.size || "—"} / {item.color || "—"}
                  </td>
                  <td className="py-2">{item.quantity}</td>
                  <td className="py-2">{money(Number(item.unit_price))}</td>
                  <td className="py-2">{money(Number(item.line_total) - Number(item.discount || 0))}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="shop-box mt-4 mr-auto max-w-xs space-y-1 text-sm">
            <p className="flex justify-between">
              <span>الإجمالي قبل الخصم</span>
              <b>{money(Number(invoice ? invoice.subtotal : order.subtotal))}</b>
            </p>
            {invoice && Number(invoice.discount) > 0 ? (
              <p className="flex justify-between">
                <span>الخصم</span>
                <b>{money(Number(invoice.discount))}</b>
              </p>
            ) : null}
            {Number(invoice ? invoice.shipping : order.shipping) > 0 ? (
              <p className="flex justify-between">
                <span>الشحن</span>
                <b>{money(Number(invoice ? invoice.shipping : order.shipping))}</b>
              </p>
            ) : null}
            <p className="flex justify-between border-t border-slate-200 pt-2 text-base">
              <span>الصافي</span>
              <b>{money(Number(invoice ? invoice.total : order.total))}</b>
            </p>
            <p className="flex justify-between">
              <span>المدفوع</span>
              <b>{money(Number(invoice ? invoice.paid : order.paid))}</b>
            </p>
            <p className="flex justify-between">
              <span>المتبقي</span>
              <b>{money(Number(invoice ? invoice.due : order.due))}</b>
            </p>
          </div>

          {order.payments.length > 0 ? (
            <div className="mt-5 text-sm">
              <p className="mb-1 font-bold">الدفعات</p>
              <ul className="space-y-1">
                {order.payments.map((payment, index) => (
                  <li key={index} className="flex justify-between border-b border-dashed border-slate-200 py-1">
                    <span>
                      {methodLabel(payment.method)} · {cairoDate(payment.at)}
                    </span>
                    <b>{money(Number(payment.amount))}</b>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {invoice ? null : (
            <p className="mt-5 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
              هذه نسخة الطلب قبل التسليم. تُصدر الفاتورة النهائية عند استلام الطلب من الفرع.
            </p>
          )}

          <footer className="mt-6 border-t border-slate-200 pt-3 text-xs text-slate-500">
            <p>شكرًا لتعاملكم مع {BRAND_TRADEMARK}.</p>
            <p className="mt-1">{shopAddress}</p>
          </footer>
        </article>
      </div>
    </main>
  );
}
