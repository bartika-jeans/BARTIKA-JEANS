import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { Shell } from "@/components/shell";

const ORDER_SELECT =
  "id,order_number,customer_name,customer_phone,status,payment_preference,total,paid,due,created_at,deposit_status,deposit_required,deposit_declared,deposit_confirmed_at,deposit_reference,deposit_proof_url,online_order_items(product_name_snapshot,size_snapshot,color_snapshot,quantity)" as const;

type ItemRow = {
  product_name_snapshot: string;
  size_snapshot: string | null;
  color_snapshot: string | null;
  quantity: number;
};

type OrderRow = {
  id: string;
  order_number: number;
  customer_name: string;
  customer_phone: string;
  status: string;
  payment_preference: string;
  total: number;
  paid: number;
  due: number;
  created_at: string;
  deposit_status: string;
  deposit_required: number;
  deposit_declared: number | null;
  deposit_confirmed_at: string | null;
  deposit_reference: string | null;
  deposit_proof_url: string | null;
  online_order_items: ItemRow[];
};

type PaymentRow = {
  id: string;
  order_id: string;
  amount: number;
  payment_method: string;
  reference: string | null;
  created_at: string;
};

type RefundRow = PaymentRow;

const money = (value: number) =>
  new Intl.NumberFormat("ar-EG", { style: "currency", currency: "EGP", maximumFractionDigits: 2 }).format(value);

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

const depositLabel = (status: string) =>
  status === "submitted"
    ? "العميل أرسل التحويل"
    : status === "confirmed"
      ? "تم تأكيد التحويل"
      : status === "rejected"
        ? "التحويل مرفوض"
        : status === "refunded"
          ? "تم رد التحويل"
          : "لم يُطلب تحويل";

export default async function OnlinePayments() {
  const { supabase, user, profile } = await requireAdmin();

  const { data: orderRows, error: ordersError } = await supabase
    .from("online_orders")
    .select(ORDER_SELECT)
    .order("created_at", { ascending: false })
    .limit(200);
  if (ordersError) throw new Error("تعذر تحميل الطلبات: " + ordersError.message);

  const orders = (orderRows || []) as unknown as OrderRow[];
  const orderIds = orders.map((order) => order.id);

  const [paymentsResult, refundsResult, salesResult] = orderIds.length
    ? await Promise.all([
        supabase
          .from("online_order_payments")
          .select("id,order_id,amount,payment_method,reference,created_at")
          .in("order_id", orderIds)
          .order("created_at", { ascending: false }),
        supabase
          .from("online_order_refunds")
          .select("id,order_id,amount,payment_method,reference,created_at")
          .in("order_id", orderIds)
          .order("created_at", { ascending: false }),
        supabase
          .from("sales")
          .select("id,invoice_number,source_online_order_id")
          .in("source_online_order_id", orderIds),
      ])
    : [{ data: [] as PaymentRow[], error: null }, { data: [] as RefundRow[], error: null }, { data: [], error: null }];

  if (paymentsResult.error) throw new Error("تعذر تحميل المدفوعات: " + paymentsResult.error.message);
  if (refundsResult.error) throw new Error("تعذر تحميل المردودات: " + refundsResult.error.message);
  if (salesResult.error) throw new Error("تعذر تحميل الفواتير: " + salesResult.error.message);

  const paymentsByOrder = new Map<string, PaymentRow[]>();
  for (const payment of (paymentsResult.data || []) as PaymentRow[]) {
    paymentsByOrder.set(payment.order_id, [...(paymentsByOrder.get(payment.order_id) || []), payment]);
  }
  const refundsByOrder = new Map<string, RefundRow[]>();
  for (const refund of (refundsResult.data || []) as RefundRow[]) {
    refundsByOrder.set(refund.order_id, [...(refundsByOrder.get(refund.order_id) || []), refund]);
  }
  const saleByOrder = new Map(
    ((salesResult.data || []) as { id: string; invoice_number: number; source_online_order_id: string }[]).map((sale) => [
      sale.source_online_order_id,
      sale,
    ]),
  );

  const rows = orders
    .map((order) => ({
      order,
      payments: paymentsByOrder.get(order.id) || [],
      refunds: refundsByOrder.get(order.id) || [],
      sale: saleByOrder.get(order.id),
    }))
    .filter(
      (row) =>
        row.payments.length > 0 ||
        row.refunds.length > 0 ||
        Boolean(row.order.deposit_proof_url) ||
        Number(row.order.deposit_declared || 0) > 0 ||
        (row.order.deposit_status && row.order.deposit_status !== "none"),
    );

  const transferTotal = rows.reduce(
    (sum, row) =>
      sum + row.payments.filter((payment) => payment.payment_method !== "cash").reduce((s, p) => s + Number(p.amount), 0),
    0,
  );
  const cashTotal = rows.reduce(
    (sum, row) =>
      sum + row.payments.filter((payment) => payment.payment_method === "cash").reduce((s, p) => s + Number(p.amount), 0),
    0,
  );
  const openDue = rows
    .filter((row) => row.order.status === "pending" || row.order.status === "confirmed")
    .reduce((sum, row) => sum + Number(row.order.due || 0), 0);
  const proofCount = rows.filter((row) => row.order.deposit_proof_url).length;

  return (
    <Shell user={user.email || ""} role={profile.role}>
      <div className="mb-5">
        <h2 className="text-2xl font-black">مدفوعات أونلاين وإثبات تحويل</h2>
        <p className="muted mt-1 text-sm">
          كل تحويلات العملاء وإيصالاتها في مكان واحد: اسم العميل ورقم هاتفه، الموديل المطلوب، المتبقي عليه، وصورة الإيصال مع نسخة الفاتورة.
        </p>
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="panel p-4">
          <p className="muted text-xs">تحويلات مستلمة (InstaPay / Visa)</p>
          <b className="mt-1 block text-xl">{money(transferTotal)}</b>
        </div>
        <div className="panel p-4">
          <p className="muted text-xs">مبالغ مستلمة كاش على طلبات أونلاين</p>
          <b className="mt-1 block text-xl">{money(cashTotal)}</b>
        </div>
        <div className="panel p-4">
          <p className="muted text-xs">متبقي على الطلبات المفتوحة</p>
          <b className="mt-1 block text-xl">{money(openDue)}</b>
        </div>
        <div className="panel p-4">
          <p className="muted text-xs">إيصالات تحويل مرفوعة</p>
          <b className="mt-1 block text-xl">{proofCount}</b>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="panel p-6 text-sm">
          <p className="font-bold">لا توجد مدفوعات أونلاين بعد.</p>
          <p className="muted mt-1">ستظهر هنا كل طلب أرسل العميل فيه تحويلًا أو إيصالًا.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {rows.map(({ order, payments, refunds, sale }) => {
            const proof = order.deposit_proof_url ? `/api/deposit-proof?order=${order.id}` : null;
            const items = order.online_order_items || [];
            return (
              <article key={order.id} className="panel p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-black">
                      طلب #{order.order_number} · <span className="text-emerald-800">{order.customer_name}</span>
                    </h3>
                    <p className="muted mt-1 text-xs" dir="ltr">
                      {order.customer_phone} · {new Date(order.created_at).toLocaleString("ar-EG")}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={
                        "rounded-full px-3 py-1.5 text-xs font-bold " +
                        (order.status === "pending"
                          ? "bg-amber-100 text-amber-900"
                          : order.status === "confirmed"
                            ? "bg-blue-100 text-blue-900"
                            : order.status === "fulfilled"
                              ? "bg-emerald-100 text-emerald-900"
                              : "bg-slate-100 text-slate-700")
                      }
                    >
                      {statusLabel(order.status)}
                    </span>
                    {sale ? (
                      <Link className="rounded-full bg-emerald-900 px-3 py-1.5 text-xs font-bold text-white" href={"/invoices/" + sale.id}>
                        نسخة الفاتورة #{sale.invoice_number}
                      </Link>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600">
                        لم تصدر الفاتورة بعد
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-4 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
                  <div className="space-y-3">
                    <div className="overflow-x-auto rounded-xl border border-slate-100">
                      <table>
                        <thead>
                          <tr>
                            <th>الموديل</th>
                            <th>المقاس / اللون</th>
                            <th>الكمية</th>
                          </tr>
                        </thead>
                        <tbody>
                          {items.map((item, index) => (
                            <tr key={index}>
                              <td>{item.product_name_snapshot}</td>
                              <td>
                                {item.size_snapshot || "—"} / {item.color_snapshot || "—"}
                              </td>
                              <td>{item.quantity}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="grid gap-2 text-sm sm:grid-cols-3">
                      <div className="rounded-xl bg-slate-50 p-3">
                        <p className="muted text-xs">إجمالي الطلب</p>
                        <b>{money(Number(order.total))}</b>
                      </div>
                      <div className="rounded-xl bg-emerald-50 p-3">
                        <p className="muted text-xs">المدفوع</p>
                        <b>{money(Number(order.paid))}</b>
                      </div>
                      <div className="rounded-xl bg-amber-50 p-3">
                        <p className="muted text-xs">المتبقي</p>
                        <b>{money(Number(order.due))}</b>
                      </div>
                    </div>

                    <div>
                      <p className="mb-1 text-sm font-bold">الحركات المسجلة</p>
                      {payments.length === 0 && refunds.length === 0 ? (
                        <p className="muted text-xs">لم يُسجّل أي مبلغ على هذا الطلب بعد.</p>
                      ) : (
                        <ul className="space-y-1 text-sm">
                          {payments.map((payment) => (
                            <li key={payment.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-emerald-50/60 px-3 py-2">
                              <span>
                                استلام · {methodLabel(payment.payment_method)}
                                {payment.reference ? <span className="muted" dir="ltr"> · {payment.reference}</span> : null}
                              </span>
                              <b>{money(Number(payment.amount))}</b>
                            </li>
                          ))}
                          {refunds.map((refund) => (
                            <li key={refund.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2">
                              <span>
                                رد مبلغ · {methodLabel(refund.payment_method)}
                                {refund.reference ? <span className="muted" dir="ltr"> · {refund.reference}</span> : null}
                              </span>
                              <b>-{money(Number(refund.amount))}</b>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-100 p-3">
                    <p className="text-sm font-bold">إثبات التحويل</p>
                    <p className="muted mt-1 text-xs">{depositLabel(order.deposit_status || "none")}</p>
                    <p className="mt-2 text-sm">
                      المبلغ المُعلن: <b>{money(Number(order.deposit_declared || 0))}</b>
                    </p>
                    {order.deposit_reference ? (
                      <p className="mt-1 text-xs">
                        مرجع التحويل: <b dir="ltr">{order.deposit_reference}</b>
                      </p>
                    ) : null}
                    {order.deposit_confirmed_at ? (
                      <p className="muted mt-1 text-xs">تأكيد الاستلام: {new Date(order.deposit_confirmed_at).toLocaleString("ar-EG")}</p>
                    ) : null}
                    {proof ? (
                      <a href={proof} target="_blank" rel="noreferrer" className="mt-3 block">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={proof} alt="إيصال التحويل" className="max-h-72 w-auto rounded-lg border" />
                        <span className="mt-2 inline-block text-xs font-bold text-emerald-800 underline">فتح الصورة بحجمها الكامل</span>
                      </a>
                    ) : (
                      <p className="muted mt-3 text-xs">لا توجد صورة إيصال محفوظة لهذا الطلب.</p>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </Shell>
  );
}
