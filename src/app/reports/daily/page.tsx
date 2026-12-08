import Link from "next/link";
import { money } from "@/lib/money";
import { hasPermission, requirePermission } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { cairoDayRange, cairoToday, isValidDay } from "@/lib/day-range";
import { displayDay, formatDayInput, parseDayInput } from "@/lib/date-input";
import {
  isSaleFilterActive,
  readSaleFilter,
  resolveFilteredSaleIds,
  saleFilterOptions,
} from "@/lib/sale-filter";
import { PrintButton } from "./print-button";
import { SavePanel } from "./save-panel";


const methodNames: Record<string, string> = { cash: "كاش", instapay: "InstaPay", visa: "فيزا" };

export default async function DailyReport({
  searchParams,
}: {
  searchParams: Promise<{ day?: string; category?: string; type?: string; style?: string }>;
}) {
  const { supabase, user, profile } = await requirePermission("reports.read");
  const q = await searchParams;
  const day = parseDayInput(q.day) ?? cairoToday();
  const { from, to } = cairoDayRange(day);
  const canReadExpenses = await hasPermission(supabase, profile.role, "expenses.read");
  const filter = readSaleFilter(q);
  const filterActive = isSaleFilterActive(filter);
  const options = await saleFilterOptions(supabase);
  const matchedSaleIds = await resolveFilteredSaleIds(supabase, filter);
  // An empty match set must yield no sales, not every sale.
  const saleIdScope =
    matchedSaleIds && matchedSaleIds.length === 0
      ? ["00000000-0000-0000-0000-000000000000"]
      : matchedSaleIds;

  const [sales, pays, exp, setl] = await Promise.all([
    (saleIdScope
      ? supabase
          .from("sales")
          .select("id,total,paid,due,discount_amount,status")
          .neq("status", "void")
          .gte("created_at", from)
          .lt("created_at", to)
          .in("id", saleIdScope)
          .limit(5000)
      : supabase
          .from("sales")
          .select("id,total,paid,due,discount_amount,status")
          .neq("status", "void")
          .gte("created_at", from)
          .lt("created_at", to)
          .limit(5000)),
    (saleIdScope
      ? supabase
          .from("payments")
          .select("method,amount,sales!inner(status)")
          .neq("sales.status", "void")
          .gte("created_at", from)
          .lt("created_at", to)
          .in("sale_id", saleIdScope)
          .limit(10000)
      : supabase
          .from("payments")
          .select("method,amount,sales!inner(status)")
          .neq("sales.status", "void")
          .gte("created_at", from)
          .lt("created_at", to)
          .limit(10000)),
    canReadExpenses
      ? supabase
          .from("expenses")
          .select("amount,payment_method")
          .gte("created_at", from)
          .lt("created_at", to)
          .limit(5000)
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("exchange_settlements")
      .select("direction,payment_method,amount")
      .gte("created_at", from)
      .lt("created_at", to)
      .limit(5000),
  ]);
  if (sales.error || pays.error || exp.error || setl.error) {
    throw new Error(
      sales.error?.message || pays.error?.message || exp.error?.message || setl.error?.message,
    );
  }

  const rows = sales.data || [];
  const matchedReport = filterActive
    ? await supabase.rpc("get_financial_report_filtered", {
        p_from: from,
        p_to: to,
        p_category: filter.category || null,
        p_type: filter.type || null,
        p_style: filter.style || null,
      })
    : null;
  if (matchedReport?.error) throw new Error(matchedReport.error.message);
  const matchedJson = (matchedReport?.data || null) as {
    matched_items_count?: number | null;
    matched_total?: number | null;
    matched_cogs_total?: number | null;
    matched_gross_profit?: number | null;
    matched_cost_snapshot_missing_items?: number | null;
  } | null;
  const matchedItems = Number(matchedJson?.matched_items_count || 0);
  const matchedTotal = Number(matchedJson?.matched_total || 0);
  const matchedCogs =
    matchedJson?.matched_cogs_total === null || matchedJson?.matched_cogs_total === undefined
      ? null
      : Number(matchedJson.matched_cogs_total);
  const matchedGross =
    matchedJson?.matched_gross_profit === null || matchedJson?.matched_gross_profit === undefined
      ? null
      : Number(matchedJson.matched_gross_profit);
  const matchedCostMissing = Number(matchedJson?.matched_cost_snapshot_missing_items || 0);
  const invoiceTotal = (sales.data || []).reduce((a, r) => a + Number(r.total || 0), 0);
  const sum = (k: "total" | "paid" | "due" | "discount_amount") =>
    rows.reduce((a, r) => a + Number(r[k] || 0), 0);
  const byMethod: Record<string, number> = {};
  for (const p of pays.data || []) byMethod[p.method] = (byMethod[p.method] || 0) + Number(p.amount);
  const expByMethod: Record<string, number> = {};
  for (const e of exp.data || [])
    expByMethod[e.payment_method] = (expByMethod[e.payment_method] || 0) + Number(e.amount);
  const expTotal = Object.values(expByMethod).reduce((a, b) => a + b, 0);
  const refunds: Record<string, number> = {};
  const exCollected: Record<string, number> = {};
  for (const x of setl.data || []) {
    const bucket = x.direction === "refund" ? refunds : exCollected;
    bucket[x.payment_method] = (bucket[x.payment_method] || 0) + Number(x.amount);
  }
  const refundTotal = Object.values(refunds).reduce((a, b) => a + b, 0);
  const exCollectedTotal = Object.values(exCollected).reduce((a, b) => a + b, 0);
  const cashNet =
    (byMethod.cash || 0) -
    (expByMethod.cash || 0) -
    (refunds.cash || 0) +
    (exCollected.cash || 0);

  const line = (label: string, value: string, strong = false) => (
    <div className={`flex justify-between border-b border-dashed py-2 ${strong ? "font-black" : ""}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );

  return (
    <Shell user={user.email || ""} role={profile.role}>
      <div className="no-print mb-5 flex flex-wrap items-end gap-3">
        <h2 className="text-2xl font-black">ملخص إغلاق اليوم (Z)</h2>
        <form className="flex flex-wrap items-end gap-2" method="get">
          <input className="field" type="text" name="day" defaultValue={formatDayInput(day)} placeholder="يوم/شهر/سنة" inputMode="numeric" dir="ltr" />
          <label className="flex flex-col gap-1 text-sm">
            <span className="muted">القسم</span>
            <select name="category" defaultValue={filter.category} className="field">
              <option value="">كل الأقسام</option>
              {options.categories.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="muted">النوع</span>
            <select name="type" defaultValue={filter.type} className="field">
              <option value="">كل الأنواع</option>
              {options.types.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="muted">الستايل</span>
            <select name="style" defaultValue={filter.style} className="field">
              <option value="">كل الستايلات</option>
              {options.styles.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </label>
          <button className="btn btn-gold">عرض</button>
        </form>
        <PrintButton />
        <Link className="btn" href="/reports">التقارير</Link>
      </div>
      {profile.role === "admin" ? <SavePanel day={day} /> : null}
      {filterActive ? (
        <p className="panel mx-auto mb-3 max-w-md p-3 text-xs">
          الأرقام محسوبة على الفواتير اللي فيها منتجات من الفلتر المختار
          {filter.category ? ` · القسم: ${filter.category}` : ""}
          {filter.type ? ` · النوع: ${filter.type}` : ""}
          {filter.style ? ` · الستايل: ${filter.style}` : ""}
          . المصروفات كلها لليوم، مش مربوطة بالفلتر.
        </p>
      ) : null}
      <div id="bartika-z-print" className="panel mx-auto max-w-md p-5">
        <h3 className="mb-1 text-center text-lg font-black">بارتيكا جينز</h3>
        <p className="muted mb-3 text-center text-sm">إغلاق يوم {displayDay(day)}</p>
        {filterActive ? (
          <p className="muted mb-2 text-center text-xs">
            فلتر: {[filter.category, filter.type, filter.style].filter(Boolean).join(" / ")}
          </p>
        ) : null}
        {line("عدد الفواتير", String(rows.length))}
        {line(filterActive ? "إجمالي الفواتير (كاش الفواتير كاملة)" : "إجمالي المبيعات", money(sum("total")), true)}
        {filterActive ? line("منها بنود الفلتر", money(matchedTotal), true) : null}
        {filterActive ? line("عدد بنود الفلتر", String(matchedItems)) : null}
        {filterActive && profile.role === "admin" && matchedCogs !== null
          ? line("تكلفة بنود الفلتر", money(matchedCogs))
          : null}
        {filterActive && profile.role === "admin" && matchedGross !== null
          ? line("ربح بنود الفلتر", money(matchedGross))
          : null}
        {filterActive && Math.abs(invoiceTotal - matchedTotal) >= 0.01
          ? line("بنود مش من الفلتر", money(invoiceTotal - matchedTotal))
          : null}
        {filterActive && profile.role === "admin" && matchedCogs === null && matchedCostMissing > 0
          ? line("تكلفة بنود الفلتر", "مخفية: فيه بنود من غير لقطة تكلفة")
          : null}
        {line("إجمالي الخصومات", money(sum("discount_amount")))}
        {line("المدفوع", money(sum("paid")))}
        {line("المتبقي (آجل)", money(sum("due")))}
        <h4 className="mt-4 font-black">المقبوضات حسب الطريقة</h4>
        {Object.keys(methodNames).map((m) => line(methodNames[m], money(byMethod[m] || 0)))}
        <h4 className="mt-4 font-black">المرتجعات والاستبدال</h4>
        {line("مبالغ مردودة للعملاء", money(refundTotal))}
        {line("فروق محصلة من الاستبدال", money(exCollectedTotal))}
        {canReadExpenses && (
          <>
            <h4 className="mt-4 font-black">المصروفات</h4>
            {line("إجمالي المصروفات", money(expTotal))}
            {line("صافي الكاش (بعد المصروفات والمرتجعات)", money(cashNet), true)}
          </>
        )}
        <p className="muted mt-4 text-xs">
          اليوم بتوقيت القاهرة. الفواتير الملغاة غير محسوبة. للجرد الفعلي للدرج استخدم إغلاق الوردية من الخزينة.
        </p>
      </div>
    </Shell>
  );
}
