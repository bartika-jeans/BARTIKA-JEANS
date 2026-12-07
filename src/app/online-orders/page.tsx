import { ActionForm } from "@/components/action-form";
import { IdempotencyKeyField } from "@/components/idempotency-key";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { setOnlineOrderStatus, recordOnlineOrderPayment, recordOnlineOrderRefund, confirmOnlineOrderDeposit, fulfillOnlineOrder } from "@/app/actions";
import { depositStatusLabel } from "@/lib/checkout";

type DepositFields = {
  customer_id: string | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  delivery_location_url: string | null;
  deposit_percent_snapshot: number;
  deposit_required: number;
  deposit_status: string;
  deposit_reference: string | null;
  deposit_proof_url: string | null;
  deposit_submitted_at: string | null;
  deposit_declared: number | null;
  deposit_confirmed_at: string | null;
  idempotency_key?: string | null;
};

const BASE_ORDER_SELECT =
  "id,order_number,customer_name,customer_phone,delivery_method,delivery_address,customer_notes,status,subtotal,total,shipping_amount,shipping_zone_name_snapshot,shipping_company_name_snapshot,payment_preference,paid,due,payment_status,created_at,expires_at,online_order_items(id,product_name_snapshot,size_snapshot,color_snapshot,quantity,unit_price,line_total,out_of_stock)" as const;
const DEPOSIT_ORDER_SELECT =
  "id,idempotency_key,order_number,customer_name,customer_phone,delivery_method,delivery_address,customer_notes,status,subtotal,total,shipping_amount,shipping_zone_name_snapshot,shipping_company_name_snapshot,payment_preference,paid,due,payment_status,created_at,expires_at,customer_id,delivery_lat,delivery_lng,delivery_location_url,deposit_percent_snapshot,deposit_required,deposit_status,deposit_reference,deposit_proof_url,deposit_submitted_at,deposit_confirmed_at,deposit_declared,online_order_items(id,product_name_snapshot,size_snapshot,color_snapshot,quantity,unit_price,line_total,out_of_stock)" as const;

export default async function OnlineOrders() {
  const { supabase, user, profile } = await requireAdmin();
  const { data: openSessions, error: sessionsError } = await supabase
    .from("cash_sessions")
    .select("id,seller_id,opened_at")
    .eq("status", "open")
    .order("opened_at", { ascending: false });

  // The deposit/location columns come from additive migration 0049. Until it is run
  // the select fails, so fall back to the base columns and keep the screen working.
  const depositAttempt = await supabase
    .from("online_orders")
    .select(DEPOSIT_ORDER_SELECT)
    .order("created_at", { ascending: false })
    .limit(100);
  const baseAttempt = depositAttempt.error
    ? await supabase
        .from("online_orders")
        .select(BASE_ORDER_SELECT)
        .order("created_at", { ascending: false })
        .limit(100)
    : null;
  const orders = (baseAttempt ? baseAttempt.data : depositAttempt.data) as unknown as NonNullable<
    typeof depositAttempt.data
  >;
  const error = depositAttempt.error ? baseAttempt?.error : null;
  if (error || sessionsError) throw new Error(error?.message || sessionsError?.message);

  const orderIds = (orders || []).map((order) => order.id);
  const [{ data: sales }, { data: payments }, { data: refunds }] = orderIds.length
    ? await Promise.all([
        supabase.from("sales").select("id,invoice_number,source_online_order_id").in("source_online_order_id", orderIds),
        supabase.from("online_order_payments").select("id,order_id,amount,payment_method,reference,cash_session_id,created_at").in("order_id", orderIds).order("created_at", { ascending: false }),
        supabase.from("online_order_refunds").select("id,order_id,amount,payment_method,reference,cash_session_id,created_at").in("order_id", orderIds).order("created_at", { ascending: false }),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];

  const saleByOrder = new Map((sales || []).map((sale) => [sale.source_online_order_id, sale]));
  const paymentsByOrder = new Map<string, typeof payments>();
  const refundsByOrder = new Map<string, typeof refunds>();
  for (const payment of payments || []) {
    paymentsByOrder.set(payment.order_id, [...(paymentsByOrder.get(payment.order_id) || []), payment]);
  }
  for (const refund of refunds || []) {
    refundsByOrder.set(refund.order_id, [...(refundsByOrder.get(refund.order_id) || []), refund]);
  }

  const tills = (openSessions || []).map((session) => ({
    id: session.id,
    label: `بائع ${session.seller_id.slice(0, 8)} · ${new Date(session.opened_at).toLocaleTimeString("ar-EG")}`,
  }));
  const money = (value: number) =>
    new Intl.NumberFormat("ar-EG", { style: "currency", currency: "EGP", maximumFractionDigits: 2 }).format(value);
  const methodName = (method: string) =>
    method === "cash" ? "كاش" : method === "instapay" ? "InstaPay" : "Visa";

  return (
    <Shell user={user.email || ""} role={profile.role}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black">طلبات المتجر الإلكتروني</h2>
          <p className="muted mt-1 text-sm">مراجعة الطلبات، تحصيلها أو ردها، ثم تحويل الطلب المسدد إلى فاتورة مبيعات عند التسليم.</p>
        </div>
        <Link href="/online-payments" className="rounded-xl bg-emerald-900 px-4 py-2 text-sm font-bold text-white">
          مدفوعات أونلاين وإثبات تحويل
        </Link>
      </div>
      <div className="space-y-4">
        {(orders || []).map((order) => {
          const extra = order as unknown as Partial<DepositFields>;
          const depositRequired = Number(extra.deposit_required || 0);
          const depositStatus = extra.deposit_status || "none";
          const depositProof = extra.deposit_proof_url ? `/api/deposit-proof?order=${order.id}` : null;
          const locationUrl = extra.delivery_location_url || null;
          const hasCoords = extra.delivery_lat !== null && extra.delivery_lat !== undefined && extra.delivery_lng !== null && extra.delivery_lng !== undefined;
          const mapLink = locationUrl || (hasCoords ? "https://www.google.com/maps?q=" + extra.delivery_lat + "," + extra.delivery_lng : null);
          const sale = saleByOrder.get(order.id);
          const orderPayments = paymentsByOrder.get(order.id) || [];
          const orderRefunds = refundsByOrder.get(order.id) || [];
          const canPay = order.status === "pending" || order.status === "confirmed";
          const canRefund = canPay && Number(order.paid) > 0.009;
          const canHandover = order.status === "confirmed";
          const handoverBase = Number(order.subtotal || 0);
          const handoverShipping = Number(order.shipping_amount || 0);

          return (
            <article key={order.id} className="panel p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-black">طلب #{order.order_number}</h3>
                  <p className="muted mt-1 text-xs">{new Date(order.created_at).toLocaleString("ar-EG")}</p>
                  {(order.status === "pending" || order.status === "confirmed") && Number(order.paid) <= 0.009 ? (
                    <p className="mt-1 text-xs text-amber-800">
                      انتهاء الحجز: {new Date(order.expires_at).toLocaleString("ar-EG")}
                    </p>
                  ) : null}
                </div>
                {(order.online_order_items || []).some((item) => item.out_of_stock) ? (
                  <span className="rounded-full bg-red-600 px-3 py-2 text-xs font-bold text-white">
                    فيه مقاس غير متوفر
                  </span>
                ) : null}
                <span className={"rounded-full px-3 py-2 text-xs font-bold " + (
                  order.status === "pending" ? "bg-amber-100 text-amber-900" :
                  order.status === "confirmed" ? "bg-blue-100 text-blue-900" :
                  order.status === "fulfilled" ? "bg-emerald-100 text-emerald-900" :
                  "bg-slate-100 text-slate-700"
                )}>
                  {order.status === "pending" ? "بانتظار المراجعة" :
                   order.status === "confirmed" ? "تم التأكيد" :
                   order.status === "fulfilled" ? "تم التسليم" : "ملغي"}
                </span>
              </div>
              <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                <div><span className="muted">العميل: </span><b>{order.customer_name}</b></div>
                <div><span className="muted">الهاتف: </span><b dir="ltr">{order.customer_phone}</b></div>
                <div><span className="muted">الاستلام: </span><b>{order.delivery_method === "delivery" ? "توصيل" : "استلام من الفرع"}</b></div>
                {order.delivery_method === "delivery" ? <div><span className="muted">العنوان: </span><b>{order.delivery_address}</b></div> : null}
                {order.delivery_method === "delivery" ? (
                  <div>
                    <span className="muted">الموقع: </span>
                    {mapLink ? (
                      <a href={mapLink} target="_blank" rel="noreferrer" className="font-bold text-emerald-800 underline">
                        فتح على الخريطة
                      </a>
                    ) : (
                      <span className="muted">لم يرسل العميل موقعه</span>
                    )}
                  </div>
                ) : null}
                {order.delivery_method === "delivery" ? <div><span className="muted">شركة الشحن / المنطقة: </span><b>{order.shipping_company_name_snapshot || "—"} · {order.shipping_zone_name_snapshot || "—"}</b></div> : null}
                <div><span className="muted">طريقة الدفع المفضلة: </span><b>{order.payment_preference === "cod" ? "الدفع عند الاستلام" : order.payment_preference === "pickup_cash" ? "نقدًا عند الاستلام من الفرع" : order.payment_preference === "instapay" ? "InstaPay" : "Visa"}</b></div>
                {order.customer_notes ? <div className="sm:col-span-2"><span className="muted">ملاحظات: </span>{order.customer_notes}</div> : null}
              </div>

              <div className="mt-4 overflow-x-auto rounded-xl border border-slate-100">
                <table>
                  <thead><tr><th>الصنف</th><th>المقاس / اللون</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead>
                  <tbody>
                    {(order.online_order_items || []).map((item) => (
                      <tr key={item.id} className={item.out_of_stock ? "bg-red-50" : undefined}>
                        <td>
                          {item.product_name_snapshot}
                          {item.out_of_stock ? (
                            <span className="ms-2 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">غير متوفر</span>
                          ) : null}
                        </td>
                        <td>{item.size_snapshot || "—"} / {item.color_snapshot || "—"}</td>
                        <td>{item.quantity}</td>
                        <td>{money(Number(item.unit_price))}</td>
                        <td>{money(Number(item.line_total))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-4">
                <div className="rounded-xl bg-slate-50 p-3"><p className="muted text-xs">قيمة المنتجات</p><b>{money(Number(order.subtotal))}</b></div>
                <div className="rounded-xl bg-blue-50 p-3"><p className="muted text-xs">الشحن</p><b>{money(Number(order.shipping_amount))}</b></div>
                <div className="rounded-xl bg-slate-50 p-3"><p className="muted text-xs">إجمالي الطلب</p><b>{money(Number(order.total))}</b></div>
                <div className="rounded-xl bg-emerald-50 p-3"><p className="muted text-xs">المدفوع الصافي</p><b>{money(Number(order.paid))}</b></div>
                <div className="rounded-xl bg-amber-50 p-3"><p className="muted text-xs">المتبقي</p><b>{money(Number(order.due))}</b></div>
              </div>

              {depositRequired > 0 ? (
                <div className={"mt-4 rounded-xl border p-3 " + (
                  depositStatus === "confirmed" ? "border-emerald-200 bg-emerald-50" :
                  depositStatus === "submitted" ? "border-blue-200 bg-blue-50" : "border-amber-300 bg-amber-50"
                )}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-black">العربون: {money(depositRequired)} ({Number(extra.deposit_percent_snapshot || 0)}%)</h4>
                    <span className="rounded-full bg-white px-2 py-1 text-xs font-bold">{depositStatusLabel(depositStatus)}</span>
                  </div>
                  <div className="muted mt-1 text-xs">
                    {extra.deposit_declared ? (
                      <span className="mt-1 block">المبلغ المعلن من العميل: <b>{money(Number(extra.deposit_declared))}</b></span>
                    ) : null}
                    {extra.deposit_reference ? <>مرجع التحويل: <b dir="ltr">{extra.deposit_reference}</b></> : "لم يُدخل العميل مرجع تحويل بعد."}
                    {extra.deposit_submitted_at ? " · أُرسل في " + new Date(extra.deposit_submitted_at).toLocaleString("ar-EG") : ""}
                    {extra.deposit_confirmed_at ? " · أُكد في " + new Date(extra.deposit_confirmed_at).toLocaleString("ar-EG") : ""}
                  </div>
                  {extra.deposit_proof_url ? (
                    depositProof ? (
                      <>
                        <a href={depositProof} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-bold text-emerald-800 underline">
                          عرض صورة إيصال التحويل (رابط مؤقت)
                        </a>
                        <a href={depositProof} target="_blank" rel="noreferrer" className="mt-2 block">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={depositProof} alt="إيصال التحويل" className="max-h-64 w-auto rounded-lg border" />
                        </a>
                      </>
                    ) : (
                      <p className="mt-2 text-xs">صورة الإيصال محفوظة على Cloudinary بشكل خاص؛ افتحها من لوحة Cloudinary.</p>
                    )
                  ) : null}
                  {depositStatus !== "confirmed" && (order.status === "pending" || order.status === "confirmed") ? (
                    <ActionForm action={confirmOnlineOrderDeposit} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                      <input type="hidden" name="order_id" value={order.id} />
                      <IdempotencyKeyField />
                      <label className="text-xs font-bold">طريقة وصول العربون
                        <select className="field mt-1" name="method" defaultValue="instapay">
                          <option value="instapay">InstaPay</option><option value="cash">كاش</option><option value="visa">Visa</option>
                        </select>
                      </label>
                      <label className="text-xs font-bold">المبلغ المستلم فعليًا
                        <input
                          className="field mt-1"
                          name="received_amount"
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0.01"
                          dir="ltr"
                          defaultValue={(Number(extra.deposit_declared || 0) || depositRequired).toFixed(2)}
                          required
                        />
                      </label>
                      <label className="text-xs font-bold">مرجع التحويل (اختياري)
                        <input className="field mt-1" name="reference" maxLength={120} defaultValue={extra.deposit_reference || ""} dir="ltr" />
                      </label>
                      <button className="btn btn-primary">تأكيد وصول العربون</button>
                    </ActionForm>
                  ) : null}
                </div>
              ) : null}

              {orderPayments.length ? (
                <div className="mt-4 rounded-xl border p-3">
                  <h4 className="mb-2 text-sm font-black">سجل التحصيل</h4>
                  {orderPayments.map((payment) => (
                    <div key={payment.id} className="flex flex-wrap justify-between gap-2 border-b py-2 text-xs last:border-0">
                      <span>{methodName(payment.payment_method)} · {payment.reference || "بدون مرجع"} · {new Date(payment.created_at).toLocaleString("ar-EG")}</span>
                      <b>{money(Number(payment.amount))}</b>
                    </div>
                  ))}
                </div>
              ) : null}
              {orderRefunds.length ? (
                <div className="mt-3 rounded-xl border border-red-100 p-3">
                  <h4 className="mb-2 text-sm font-black text-red-800">سجل رد المبالغ</h4>
                  {orderRefunds.map((refund) => (
                    <div key={refund.id} className="flex flex-wrap justify-between gap-2 border-b py-2 text-xs last:border-0">
                      <span>{methodName(refund.payment_method)} · {refund.reference || "بدون مرجع"} · {new Date(refund.created_at).toLocaleString("ar-EG")}</span>
                      <b className="text-red-800">− {money(Number(refund.amount))}</b>
                    </div>
                  ))}
                </div>
              ) : null}

              {canPay ? (
                <div className="mt-4 grid gap-3 lg:grid-cols-2">
                  {Number(order.due) > 0.009 ? (
                    <ActionForm action={recordOnlineOrderPayment} className="rounded-xl border border-emerald-100 p-3">
                      <h4 className="mb-2 text-sm font-black">تسجيل تحصيل</h4>
                      <input type="hidden" name="order_id" value={order.id} />
                      <IdempotencyKeyField />
                      <label className="block text-xs font-bold">المبلغ
                        <input className="field mt-1" name="amount" type="number" min="0.01" max={Number(order.due)} step="0.01" defaultValue={Number(order.due).toFixed(2)} required />
                      </label>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <label className="text-xs font-bold">الطريقة
                          <select className="field mt-1" name="method" defaultValue="cash">
                            <option value="cash">كاش</option><option value="instapay">InstaPay</option><option value="visa">Visa</option>
                          </select>
                        </label>
                        <label className="text-xs font-bold">درج الكاش (اختياري)
                          <select className="field mt-1" name="cash_session_id" defaultValue="">
                            <option value="">الخزينة المركزية</option>
                            {tills.map((till) => <option key={till.id} value={till.id}>{till.label}</option>)}
                          </select>
                        </label>
                      </div>
                      <label className="mt-2 block text-xs font-bold">مرجع التحويل / الفيزا
                        <input className="field mt-1" name="reference" maxLength={120} />
                      </label>
                      <button className="btn btn-primary mt-3 w-full">حفظ التحصيل</button>
                    </ActionForm>
                  ) : null}

                  {canRefund ? (
                    <ActionForm action={recordOnlineOrderRefund} className="rounded-xl border border-red-100 p-3">
                      <h4 className="mb-2 text-sm font-black text-red-800">رد مبلغ للعميل</h4>
                      <input type="hidden" name="order_id" value={order.id} />
                      <IdempotencyKeyField />
                      <label className="block text-xs font-bold">المبلغ
                        <input className="field mt-1" name="amount" type="number" min="0.01" max={Number(order.paid)} step="0.01" defaultValue={Number(order.paid).toFixed(2)} required />
                      </label>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <label className="text-xs font-bold">طريقة الرد
                          <select className="field mt-1" name="method" defaultValue="cash">
                            <option value="cash">كاش</option><option value="instapay">InstaPay</option><option value="visa">Visa</option>
                          </select>
                        </label>
                        <label className="text-xs font-bold">درج الكاش (اختياري)
                          <select className="field mt-1" name="cash_session_id" defaultValue="">
                            <option value="">الخزينة المركزية</option>
                            {tills.map((till) => <option key={till.id} value={till.id}>{till.label}</option>)}
                          </select>
                        </label>
                      </div>
                      <label className="mt-2 block text-xs font-bold">مرجع الرد
                        <input className="field mt-1" name="reference" maxLength={120} />
                      </label>
                      <button className="btn mt-3 w-full border border-red-200 text-red-800">تسجيل الرد</button>
                    </ActionForm>
                  ) : null}
                </div>
              ) : null}

              {canHandover ? (
                <ActionForm action={fulfillOnlineOrder} className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                  <h4 className="text-sm font-black">تسليم العميل وإصدار فاتورة البيع النهائية</h4>
                  <p className="muted mt-1 text-xs leading-6">
                    عدّل سعر البيع لو حبيت، وخصم مبلغ أو نسبة من نفس السعر. الفاتورة والتقارير والمكسب هيتحسبوا على السعر النهائي بعد الخصم.
                  </p>
                  <input type="hidden" name="order_id" value={order.id} />
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    <label className="text-xs font-bold">سعر البيع (قبل الخصم)
                      <input className="field mt-1" name="price" type="number" min="0" step="0.01" dir="ltr" defaultValue={handoverBase.toFixed(2)} required />
                    </label>
                    <label className="text-xs font-bold">نوع الخصم
                      <select className="field mt-1" name="discount_type" defaultValue="amount">
                        <option value="amount">مبلغ (ج.م)</option>
                        <option value="percent">نسبة (%)</option>
                      </select>
                    </label>
                    <label className="text-xs font-bold">قيمة الخصم
                      <input className="field mt-1" name="discount_value" type="number" min="0" step="0.01" dir="ltr" defaultValue="0" />
                    </label>
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    <label className="text-xs font-bold">تحصيل الآن
                      <input className="field mt-1" name="collect_amount" type="number" min="0" step="0.01" dir="ltr" defaultValue={Number(order.due).toFixed(2)} />
                    </label>
                    <label className="text-xs font-bold">طريقة التحصيل
                      <select className="field mt-1" name="collect_method" defaultValue="cash">
                        <option value="cash">كاش</option><option value="instapay">InstaPay</option><option value="visa">Visa</option>
                      </select>
                    </label>
                    <label className="text-xs font-bold">مرجع التحويل (اختياري)
                      <input className="field mt-1" name="collect_reference" maxLength={120} dir="ltr" />
                    </label>
                  </div>
                  <p className="muted mt-2 text-[11px] leading-5">
                    الشحن {money(handoverShipping)} محسوب في الإجمالي. المتبقي الحالي على الطلب {money(Number(order.due))}.
                  </p>
                  <button className="btn btn-primary mt-3">إصدار فاتورة بيع نهائية وإنهاء الطلب</button>
                </ActionForm>
              ) : null}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  {sale ? (
                    <Link href={"/invoices/" + sale.id} className="font-bold text-emerald-800 underline">فاتورة البيع #{sale.invoice_number}</Link>
                  ) : <span className="muted">لم تصدر فاتورة بيع بعد</span>}
                  {extra.idempotency_key ? (
                    <a
                      href={`/shop/invoice?order=${order.order_number}&key=${extra.idempotency_key}`}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg border border-emerald-200 px-3 py-1.5 text-xs font-bold text-emerald-800"
                    >
                      نسخة العميل (طباعة / PDF)
                    </a>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  {order.status === "pending" ? (
                    <ActionForm action={setOnlineOrderStatus}>
                      <input type="hidden" name="order_id" value={order.id} /><input type="hidden" name="status" value="confirmed" />
                      <button className="btn btn-primary">تأكيد الطلب</button>
                    </ActionForm>
                  ) : null}
                  {canPay && Number(order.paid) <= 0.009 ? (
                    <ActionForm action={setOnlineOrderStatus}>
                      <input type="hidden" name="order_id" value={order.id} /><input type="hidden" name="status" value="cancelled" />
                      <button className="btn border border-red-200 text-red-700">إلغاء الطلب</button>
                    </ActionForm>
                  ) : null}
                  {canPay && Number(order.paid) > 0.009 ? <span className="muted self-center text-xs">رد المبلغ أولًا قبل الإلغاء</span> : null}
                </div>
              </div>
            </article>
          );
        })}
        {!orders?.length ? <div className="panel p-8 text-center muted">لا توجد طلبات إلكترونية حتى الآن.</div> : null}
      </div>
    </Shell>
  );
}
