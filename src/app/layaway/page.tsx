import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { money } from "@/lib/money";
import { displayDay } from "@/lib/date-input";
import { layawayState, paidTotal, progressPercent, remainingAmount, type LayawayStatus } from "@/lib/layaway";

const statusLabel: Record<string, string> = {
  open: "مفتوح",
  completed: "مسلَّم",
  cancelled: "ملغي",
};

function cairoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
}

export default async function LayawayPage() {
  const { supabase, user, profile } = await requirePermission("inventory.read");

  const { data: orders, error } = await supabase
    .from("layaway_orders")
    .select("id,due_date,total_amount,deposit_amount,status,created_at,customers(name,phone)")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);

  const ids = (orders || []).map((order) => order.id);
  const { data: payments, error: paymentsError } = ids.length
    ? await supabase.from("layaway_payments").select("layaway_id,amount").in("layaway_id", ids)
    : { data: [], error: null };
  if (paymentsError) throw new Error(paymentsError.message);

  const paidByOrder = new Map<string, number>();
  for (const id of ids) paidByOrder.set(id, 0);
  for (const payment of payments || []) {
    paidByOrder.set(payment.layaway_id, paidTotal([{ amount: (paidByOrder.get(payment.layaway_id) || 0) + Number(payment.amount) }]));
  }

  const today = cairoToday();
  const openCount = (orders || []).filter((order) => order.status === "open").length;

  return (
    <Shell user={user.email || ""} role={profile.role}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black">التقسيط</h2>
          <p className="muted mt-1">
            طلبات محجوزة بعربون، والباقي في تاريخ استحقاق. مفيش فاتورة ولا حركة مخزون قبل التسليم.
          </p>
        </div>
        <Link className="btn btn-primary whitespace-nowrap" href="/layaway/new">
          طلب تقسيط جديد
        </Link>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="panel p-4">
          <p className="muted text-xs">طلبات مفتوحة</p>
          <p className="mt-1 text-2xl font-black">{openCount}</p>
        </div>
        <div className="panel p-4">
          <p className="muted text-xs">إجمالي الطلبات المعروضة</p>
          <p className="mt-1 text-2xl font-black">{(orders || []).length}</p>
        </div>
      </div>

      <div className="panel table-wrap p-4">
        <table>
          <thead>
            <tr>
              <th>العميل</th>
              <th>الإجمالي</th>
              <th>المدفوع</th>
              <th>الباقي</th>
              <th>الاستحقاق</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            {(orders || []).map((order) => {
              const customer = order.customers as unknown as { name?: string; phone?: string } | null;
              const total = Number(order.total_amount);
              const paid = paidByOrder.get(order.id) || 0;
              const remaining = remainingAmount(total, paid);
              const state = layawayState(
                { total, paid, deposit: Number(order.deposit_amount), dueDate: order.due_date, status: order.status as LayawayStatus },
                today,
              );
              return (
                <tr key={order.id}>
                  <td>
                    <Link className="font-bold text-emerald-800 underline" href={`/layaway/${order.id}`}>
                      {customer?.name || "عميل"}
                    </Link>
                    <span className="muted block text-xs">{customer?.phone || ""}</span>
                  </td>
                  <td>{money(total)}</td>
                  <td>{money(paid)}</td>
                  <td className="font-bold">{money(remaining)}</td>
                  <td>
                    {displayDay(order.due_date)}
                    {order.status === "open" && state.kind === "overdue" ? (
                      <span className="mt-1 block text-xs font-bold text-red-700">متأخر</span>
                    ) : null}
                  </td>
                  <td>
                    <span className="rounded-lg bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-900">
                      {statusLabel[order.status] || order.status}
                    </span>
                    <span className="mt-2 block h-1.5 w-24 overflow-hidden rounded-full bg-emerald-100">
                      <span
                        className="block h-full rounded-full bg-emerald-700"
                        style={{ width: `${progressPercent({ total, paid, deposit: 0, dueDate: order.due_date, status: order.status as LayawayStatus })}%` }}
                      />
                    </span>
                  </td>
                </tr>
              );
            })}
            {!(orders || []).length ? (
              <tr>
                <td colSpan={6} className="muted py-6 text-center">
                  مفيش طلبات تقسيط لسه. اضغط «طلب تقسيط جديد» واختار العميل والقطع والعربون.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
