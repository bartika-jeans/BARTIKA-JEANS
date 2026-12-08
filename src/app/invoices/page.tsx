import Link from "next/link";
import { cairoDateTime } from "@/lib/cairo-time";
import { money } from "@/lib/money";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { PageHeader } from "@/components/page-header";
import { formatDayInput, parseDayInput } from "@/lib/date-input";
import { cairoDayRange } from "@/lib/day-range";

type SP = { q?: string; from?: string; to?: string; status?: string; due?: string };

export default async function Invoices({ searchParams }: { searchParams: Promise<SP> }) {
  const { supabase, user, profile } = await requireUser();
  const sp = await searchParams;
  const q = (sp.q || "").trim().slice(0, 60).replace(/[(),%*]/g, "");
  const status = sp.status === "completed" || sp.status === "void" ? sp.status : "";
  const dueOnly = sp.due === "1";

  let query = supabase
    .from("sales")
    .select("id,invoice_number,total,paid,due,status,created_at,customers(name,phone)")
    .order("created_at", { ascending: false })
    .limit(200);

  if (q) {
    const filters: string[] = [];
    if (/^\d{1,12}$/.test(q)) filters.push(`invoice_number.eq.${q}`);
    const { data: custs } = await supabase
      .from("customers")
      .select("id")
      .or(`name.ilike.%${q}%,phone.ilike.%${q}%`)
      .limit(100);
    const ids = (custs || []).map((c) => c.id);
    if (ids.length) filters.push(`customer_id.in.(${ids.join(",")})`);
    query = filters.length ? query.or(filters.join(",")) : query.eq("id", "00000000-0000-0000-0000-000000000000");
  }
  if (status) query = query.eq("status", status);
  if (dueOnly) query = query.gt("due", 0.009);
  const fromDay = parseDayInput(sp.from);
  const toDay = parseDayInput(sp.to);
  if (fromDay) query = query.gte("created_at", cairoDayRange(fromDay).from);
  if (toDay) query = query.lt("created_at", cairoDayRange(toDay).to);

  const { data, error } = await query;
  if (error) throw new Error("تعذر تحميل الفواتير: " + error.message);
  const rows = data || [];

  return (
    <Shell user={user.email || ""} role={profile.role}>
      <PageHeader
        title="الفواتير"
        subtitle="كل فاتورة ومدفوعاتها وحالتها"
        action={<Link className="btn btn-primary" href="/pos">＋ بيع جديد</Link>}
      />
      <form method="get" className="panel mb-4 grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-6">
        <input className="field xl:col-span-2" name="q" defaultValue={q} placeholder="رقم الفاتورة أو اسم/رقم العميل" />
        <input className="field" name="from" defaultValue={formatDayInput(fromDay)} placeholder="يوم/شهر/سنة" inputMode="numeric" dir="ltr" aria-label="من تاريخ" />
        <input className="field" name="to" defaultValue={formatDayInput(toDay)} placeholder="يوم/شهر/سنة" inputMode="numeric" dir="ltr" aria-label="إلى تاريخ" />
        <select className="field" name="status" defaultValue={status}>
          <option value="">كل الحالات</option>
          <option value="completed">مكتملة</option>
          <option value="void">ملغاة</option>
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="due" value="1" defaultChecked={dueOnly} /> عليها متبقي فقط
        </label>
        <button className="btn btn-gold">بحث</button>
        <Link className="btn" href="/invoices">مسح</Link>
      </form>
      <div className="panel table-wrap p-4">
        <p className="muted mb-2 text-xs">{rows.length} فاتورة{rows.length === 200 ? " (أول 200، ضيّق البحث)" : ""}</p>
        <table>
          <thead>
            <tr>
              <th>رقم</th>
              <th>العميل</th>
              <th>التاريخ</th>
              <th>الإجمالي</th>
              <th>المدفوع</th>
              <th>المتبقي</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((invoice) => {
              const c = Array.isArray(invoice.customers) ? invoice.customers[0] : invoice.customers;
              return (
                <tr key={invoice.id}>
                  <td>
                    <Link className="font-bold text-emerald-800 underline" href={"/invoices/" + invoice.id}>
                      #{invoice.invoice_number}
                    </Link>
                  </td>
                  <td>{c ? `${c.name} ${c.phone ? "· " + c.phone : ""}` : "—"}</td>
                  <td>{cairoDateTime(invoice.created_at)}</td>
                  <td>{money(Number(invoice.total))}</td>
                  <td>{money(Number(invoice.paid))}</td>
                  <td>{money(Number(invoice.due))}</td>
                  <td>{invoice.status === "void" ? "ملغاة" : invoice.status === "completed" ? "مكتملة" : invoice.status}</td>
                </tr>
              );
            })}
            {!rows.length ? (
              <tr><td colSpan={7} className="py-6 text-center muted">لا توجد فواتير مطابقة.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
