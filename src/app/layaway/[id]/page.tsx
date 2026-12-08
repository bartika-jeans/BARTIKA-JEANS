import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { ActionForm } from "@/components/action-form";
import { money } from "@/lib/money";
import { cairoDateTime } from "@/lib/cairo-time";
import { displayDay } from "@/lib/date-input";
import { canComplete, layawayState, paidTotal, progressPercent, remainingAmount, type LayawayStatus } from "@/lib/layaway";
import { addLayawayPayment, cancelLayaway, completeLayaway } from "@/app/layaway/actions";

const statusLabel: Record<string, string> = { open: "مفتوح", completed: "مسلَّم", cancelled: "ملغي" };
const methodLabel: Record<string, string> = { cash: "كاش", instapay: "إنستاباي", visa: "فيزا" };

function cairoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
}

export default async function LayawayDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user, profile } = await requirePermission("inventory.read");

  const [{ data: order, error: orderError }, { data: items, error: itemsError }, { data: payments, error: paymentsError }] =
    await Promise.all([
      supabase
        .from("layaway_orders")
        .select("id,total_amount,deposit_amount,due_date,status,notes,created_at,customers(name,phone)")
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("layaway_items")
        .select("id,quantity,unit_price,product_variants(barcode,size,color,products(name))")
        .eq("layaway_id", id),
      supabase.from("layaway_payments").select("id,amount,method,reference,created_at").eq("layaway_id", id).order("created_at"),
    ]);
  if (orderError || itemsError || paymentsError) {
    throw new Error(orderError?.message || itemsError?.message || paymentsError?.message);
  }
  if (!order) notFound();

  const customer = order.customers as unknown as { name?: string; phone?: string } | null;
  const total = Number(order.total_amount);
  const paid = paidTotal(payments || []);
  const remaining = remainingAmount(total, paid);
  const state = layawayState(
    { total, paid, deposit: Number(order.deposit_amount), dueDate: order.due_date, status: order.status as LayawayStatus },
    cairoToday(),
  );
  const ready = canComplete({
    total,
    paid,
    deposit: Number(order.deposit_amount),
    dueDate: order.due_date,
    status: order.status as LayawayStatus,
  });

  return (
    <Shell user={user.email || ""} role={profile.role}>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black">{customer?.name || "عميل"}</h2>
          <p className="muted mt-1">
            {customer?.phone || "بدون رقم"} · فُتح {cairoDateTime(order.created_at)} · {statusLabel[order.status] || order.status}
          </p>
        </div>
        <Link className="btn" href="/layaway">
          رجوع للقائمة
        </Link>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <div className="panel p-4">
          <p className="muted text-xs">الإجمالي</p>
          <p className="mt-1 text-xl font-black">{money(total)}</p>
        </div>
        <div className="panel p-4">
          <p className="muted text-xs">المدفوع</p>
          <p className="mt-1 text-xl font-black">{money(paid)}</p>
          <span className="mt-2 block h-1.5 w-full overflow-hidden rounded-full bg-emerald-100">
            <span
              className="block h-full rounded-full bg-emerald-700"
              style={{ width: `${progressPercent({ total, paid, deposit: 0, dueDate: order.due_date, status: order.status as LayawayStatus })}%` }}
            />
          </span>
        </div>
        <div className="panel p-4">
          <p className="muted text-xs">الباقي</p>
          <p className="mt-1 text-xl font-black">{money(remaining)}</p>
        </div>
        <div className="panel p-4">
          <p className="muted text-xs">الاستحقاق</p>
          <p className="mt-1 text-xl font-black">{displayDay(order.due_date)}</p>
          {order.status === "open" ? (
            <p className={"mt-1 text-xs font-bold " + (state.kind === "overdue" ? "text-red-700" : "text-emerald-800")}>
              {state.kind === "overdue"
                ? `متأخر ${Math.abs(state.daysLeft)} يوم`
                : `باقي ${state.daysLeft} يوم`}
            </p>
          ) : null}
        </div>
      </div>

      <div className="panel table-wrap mb-4 p-4">
        <p className="mb-3 font-black">القطع المحجوزة</p>
        <table>
          <thead>
            <tr>
              <th>القطعة</th>
              <th>الباركود</th>
              <th>الكمية</th>
              <th>سعر الوحدة</th>
              <th>الإجمالي</th>
            </tr>
          </thead>
          <tbody>
            {(items || []).map((item) => {
              const variant = item.product_variants as unknown as
                | { barcode?: string; size?: string; color?: string; products?: { name?: string } }
                | null;
              const unit = Number(item.unit_price);
              return (
                <tr key={item.id}>
                  <td>
                    {variant?.products?.name || "قطعة"}
                    <span className="muted block text-xs">
                      {[variant?.size, variant?.color].filter(Boolean).join(" · ")}
                    </span>
                  </td>
                  <td dir="ltr">{variant?.barcode || ""}</td>
                  <td>{item.quantity}</td>
                  <td>{money(unit)}</td>
                  <td className="font-bold">{money(unit * Number(item.quantity))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="panel p-4">
          <p className="mb-3 font-black">الدفعات</p>
          <table>
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>الطريقة</th>
                <th>المبلغ</th>
                <th>مرجع</th>
              </tr>
            </thead>
            <tbody>
              {(payments || []).map((payment) => (
                <tr key={payment.id}>
                  <td>{cairoDateTime(payment.created_at)}</td>
                  <td>{methodLabel[payment.method] || payment.method}</td>
                  <td className="font-bold">{money(payment.amount)}</td>
                  <td className="muted">{payment.reference || "—"}</td>
                </tr>
              ))}
              {!(payments || []).length ? (
                <tr>
                  <td colSpan={4} className="muted py-4 text-center">
                    مفيش دفعات على الطلب ده.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="panel p-4">
          <p className="mb-3 font-black">تسجيل دفعة</p>
          {order.status !== "open" ? (
            <p className="muted">الطلب مقفول، مش بيقبل دفعات جديدة.</p>
          ) : ready ? (
            <div className="grid gap-2">
              <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-900">
                الطلب مسدد بالكامل. التسليم بيعمل فاتورة وحركة مخزون، والمبلغ المسدد بيتسجل «محصّلة مقدماً».
              </p>
              <ActionForm action={completeLayaway} className="grid gap-2">
                <input type="hidden" name="layaway_id" value={order.id} />
                <button className="btn btn-primary">تسليم الطلب وإنشاء الفاتورة</button>
              </ActionForm>
            </div>
          ) : (
            <ActionForm action={addLayawayPayment} className="grid gap-2">
              <input type="hidden" name="layaway_id" value={order.id} />
              <label className="grid gap-1">
                <span className="text-xs font-bold">المبلغ (جنيه)</span>
                <input className="field" name="amount" inputMode="decimal" placeholder={String(remaining)} required />
              </label>
              <label className="grid gap-1">
                <span className="text-xs font-bold">طريقة الدفع</span>
                <select className="field" name="method" defaultValue="cash">
                  <option value="cash">كاش</option>
                  <option value="instapay">إنستاباي</option>
                  <option value="visa">فيزا</option>
                </select>
              </label>
              <label className="grid gap-1">
                <span className="text-xs font-bold">مرجع (اختياري)</span>
                <input className="field" name="reference" placeholder="رقم عملية أو ملاحظة" />
              </label>
              <button className="btn btn-primary mt-1">تسجيل الدفعة</button>
            </ActionForm>
          )}
          {order.status === "open" ? (
            <ActionForm action={cancelLayaway} className="mt-4 grid gap-2 border-t border-emerald-100 pt-3">
              <input type="hidden" name="layaway_id" value={order.id} />
              <label className="grid gap-1">
                <span className="text-xs font-bold">سبب الإلغاء (اختياري)</span>
                <input className="field" name="reason" placeholder="مثال: العميل تراجع" />
              </label>
              <button className="btn">إلغاء الطلب ورجوع القطع للمخزون</button>
            </ActionForm>
          ) : null}
          {order.notes ? <p className="muted mt-3 text-xs">ملاحظات: {order.notes}</p> : null}
        </div>
      </div>
    </Shell>
  );
}
