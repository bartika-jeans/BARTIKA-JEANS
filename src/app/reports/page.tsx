import Link from "next/link";
import { cairoDateTime } from "@/lib/cairo-time";
import { money } from "@/lib/money";
import { ConfirmLink } from "@/components/confirm-link";
import { requirePermission } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { cairoDayRange, cairoToday, isValidDay } from "@/lib/day-range";
import { formatDayInput, parseDayInput } from "@/lib/date-input";

type ReportJson = {
  sales_count?: number;
  sales_total?: number;
  paid_total?: number;
  due_total?: number;
  discount_total?: number;
  is_admin?: boolean;
  cogs_complete?: boolean | null;
  cost_snapshot_missing_items?: number | null;
  cogs_total?: number | null;
  gross_profit?: number | null;
  expenses_total?: number | null;
  net_profit?: number | null;
  filter_active?: boolean | null;
  matched_items_count?: number | null;
  matched_total?: number | null;
  matched_cogs_total?: number | null;
  matched_cogs_complete?: boolean | null;
  matched_cost_snapshot_missing_items?: number | null;
  matched_gross_profit?: number | null;
};


function metric(title: string, value: number, note?: string) {
  return (
    <div className="panel p-5">
      <p className="muted text-sm">{title}</p>
      <b className="mt-3 block text-2xl font-black text-emerald-950">
        {money(value)}
      </b>
      {note ? <p className="muted mt-2 text-xs">{note}</p> : null}
    </div>
  );
}

export default async function Reports({
  searchParams,
}: {
  searchParams: Promise<{ days?: string; from?: string; to?: string; category?: string; type?: string; style?: string }>;
}) {
  const { supabase, user, profile } = await requirePermission("reports.read");
  const query = await searchParams;
  const days = query.days === "7" || query.days === "90" ? Number(query.days) : 30;
  const today = cairoToday();
  const fromDay = parseDayInput(query.from) ?? "";
  const toDay = parseDayInput(query.to) ?? "";
  const now = new Date();
  const from = fromDay
    ? new Date(cairoDayRange(fromDay).from)
    : new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const to = toDay ? new Date(cairoDayRange(toDay).to) : now;
  const category = (query.category || "").trim();
  const type = (query.type || "").trim();
  const style = (query.style || "").trim();
  const isFiltered = Boolean(category || type || style);
  const rangeFromDay = fromDay || cairoToday(from);
  const rangeToDay = toDay || today;

  const filterOptions = await supabase.from("products").select("category,product_type,style").eq("is_active", true);
  if (filterOptions.error) throw new Error(filterOptions.error.message);
  const uniq = (values: (string | null | undefined)[]) =>
    Array.from(new Set(values.filter((value): value is string => Boolean(value)))).sort((a, b) =>
      a.localeCompare(b, "ar"),
    );
  const categories = uniq((filterOptions.data || []).map((row) => row.category));
  const types = uniq((filterOptions.data || []).map((row) => row.product_type));
  const styles = uniq((filterOptions.data || []).map((row) => row.style));

  // Resolve the filter to a set of sale ids without relying on nested embeds:
  // products -> variants -> sale_items -> sales.
  let filteredSaleIds: string[] | null = null;
  if (isFiltered) {
    let productsQuery = supabase.from("products").select("id");
    if (category) productsQuery = productsQuery.eq("category", category);
    if (type) productsQuery = productsQuery.eq("product_type", type);
    if (style) productsQuery = productsQuery.eq("style", style);
    const { data: matchedProducts, error: productsError } = await productsQuery;
    if (productsError) throw new Error(productsError.message);
    const productIds = (matchedProducts || []).map((row) => row.id);
    if (productIds.length === 0) {
      filteredSaleIds = [];
    } else {
      const { data: matchedVariants, error: variantsError } = await supabase
        .from("product_variants")
        .select("id")
        .in("product_id", productIds);
      if (variantsError) throw new Error(variantsError.message);
      const variantIds = (matchedVariants || []).map((row) => row.id);
      if (variantIds.length === 0) {
        filteredSaleIds = [];
      } else {
        const { data: matchedItems, error: itemsError } = await supabase
          .from("sale_items")
          .select("sale_id")
          .in("variant_id", variantIds);
        if (itemsError) throw new Error(itemsError.message);
        filteredSaleIds = Array.from(new Set((matchedItems || []).map((row) => row.sale_id)));
      }
    }
  }

  let salesQuery = supabase
    .from("sales")
    .select("id,invoice_number,total,paid,due,discount_amount,created_at,status")
    .neq("status", "void")
    .gte("created_at", from.toISOString())
    .lte("created_at", to.toISOString());
  if (filteredSaleIds) {
    if (filteredSaleIds.length === 0) filteredSaleIds = ["00000000-0000-0000-0000-000000000000"];
    salesQuery = salesQuery.in("id", filteredSaleIds);
  }

  const [{ data: reportData, error: reportError }, { data: sales, error: salesError }] =
    await Promise.all([
      supabase.rpc("get_financial_report_filtered", {
        p_from: from.toISOString(),
        p_to: to.toISOString(),
        p_category: category || null,
        p_type: type || null,
        p_style: style || null,
      }),
      salesQuery.order("created_at", { ascending: false }).limit(50),
    ]);

  if (reportError || salesError) {
    throw new Error(reportError?.message || salesError?.message || "تعذر تحميل التقرير");
  }

  const raw = reportData as ReportJson | null;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("استجابة التقرير المالي غير صالحة");
  }

  const salesCount = Number(raw.sales_count || 0);
  const salesTotal = Number(raw.sales_total || 0);
  const paidTotal = Number(raw.paid_total || 0);
  const dueTotal = Number(raw.due_total || 0);
  const discountTotal = Number(raw.discount_total || 0);
  const matchedItems = Number(raw.matched_items_count || 0);
  const matchedTotal = Number(raw.matched_total || 0);
  const matchedCogs = raw.matched_cogs_total === null || raw.matched_cogs_total === undefined
    ? null
    : Number(raw.matched_cogs_total);
  const matchedGross = raw.matched_gross_profit === null || raw.matched_gross_profit === undefined
    ? null
    : Number(raw.matched_gross_profit);
  const matchedCostMissing = Number(raw.matched_cost_snapshot_missing_items || 0);
  const matchedDifference = salesTotal - matchedTotal;
  const canSeeProfit = profile.role === "admin" && raw.is_admin === true;
  const canShowProfit = canSeeProfit && raw.cogs_complete === true;
  const missingCostSnapshots = Number(raw.cost_snapshot_missing_items || 0);

  return (
    <Shell user={user.email || ""} role={profile.role}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black tracking-tight text-emerald-950">التقارير المالية</h2>
          <p className="muted mt-1 text-sm">
            الفترة من {from.toLocaleDateString("ar-EG")} إلى {to.toLocaleDateString("ar-EG")}
          </p>
          <form method="get" className="mt-3 flex flex-wrap items-end gap-2" role="search">
            <label className="flex flex-col gap-1 text-sm">
              <span className="muted">من تاريخ</span>
              <input type="text" name="from" defaultValue={formatDayInput(rangeFromDay)} placeholder="يوم/شهر/سنة" inputMode="numeric" dir="ltr" className="field" />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="muted">إلى تاريخ</span>
              <input type="text" name="to" defaultValue={formatDayInput(rangeToDay)} placeholder="يوم/شهر/سنة" inputMode="numeric" dir="ltr" className="field" />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="muted">القسم</span>
              <select name="category" defaultValue={category} className="field">
                <option value="">كل الأقسام</option>
                {categories.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="muted">النوع</span>
              <select name="type" defaultValue={type} className="field">
                <option value="">كل الأنواع</option>
                {types.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="muted">الستايل</span>
              <select name="style" defaultValue={style} className="field">
                <option value="">كل الستايلات</option>
                {styles.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <button type="submit" className="btn btn-primary">اعرض الفترة</button>
            <Link href="/reports" className="btn border border-slate-200 bg-white text-slate-700">آخر 30 يوم</Link>
          </form>
        </div>
        <nav className="flex flex-wrap gap-2" aria-label="فترة التقرير">
          <ConfirmLink
            className="btn border border-slate-200 bg-white text-slate-700"
            href="/reports/daily"
            confirm="إغلاق اليوم يقفل وردية اليوم ويطبع ملخص Z. هل تريد المتابعة؟"
          >
            إغلاق اليوم (Z)
          </ConfirmLink>
          {[7, 30, 90].map((period) => (
            <a
              key={period}
              href={`/reports?days=${period}`}
              aria-current={days === period ? "page" : undefined}
              className={days === period ? "btn btn-primary" : "btn border border-slate-200 bg-white text-slate-700"}
            >
              {period === 7 ? "7 أيام" : period === 30 ? "30 يومًا" : "90 يومًا"}
            </a>
          ))}
        </nav>
      </div>

      {isFiltered ? (
        <p className="panel mb-4 p-4 text-sm">
          الأرقام تحت محسوبة على الفواتير اللي فيها منتجات من الفلتر المختار
          {category ? ` · القسم: ${category}` : ""}
          {type ? ` · النوع: ${type}` : ""}
          {style ? ` · الستايل: ${style}` : ""}
          . المصروفات كلها للفترة، مش مربوطة بالفلتر.
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="panel p-5">
          <p className="muted text-sm">عدد الفواتير المكتملة</p>
          <b className="mt-3 block text-2xl font-black text-emerald-950">
            {salesCount.toLocaleString("ar-EG")}
          </b>
        </div>
        {metric(
          isFiltered ? "إجمالي الفواتير المطابقة (كاش الفواتير كاملة)" : "إجمالي المبيعات بعد الخصم",
          salesTotal,
          isFiltered ? "ده كاش الفواتير اللي فيها بند واحد على الأقل من الفلتر، بالفاتورة كاملة" : undefined,
        )}
        {metric("المبالغ المحصلة", paidTotal)}
        {metric("المتبقي على العملاء", dueTotal)}
      </div>

      {isFiltered ? (
        <div className="mt-5">
          <h3 className="mb-2 text-lg font-black">بنود الفلتر: اللي المنتجات المختارة باعته فعلاً</h3>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="panel p-5">
              <p className="muted text-sm">عدد البنود المطابقة</p>
              <b className="mt-3 block text-2xl font-black text-emerald-950">
                {matchedItems.toLocaleString("ar-EG")}
              </b>
            </div>
            {metric("قيمة بنود الفلتر", matchedTotal, "بنود المنتجات المختارة بس، بعد خصم سطرها ونصيبها من خصم الفاتورة")}
            {canSeeProfit && matchedCogs !== null ? metric("تكلفة بنود الفلتر", matchedCogs) : null}
            {canSeeProfit && matchedGross !== null ? metric("ربح بنود الفلتر", matchedGross) : null}
          </div>
          {canSeeProfit && matchedCogs === null && matchedCostMissing > 0 ? (
            <p className="muted mt-2 text-xs">
              فيه {matchedCostMissing.toLocaleString("ar-EG")} بند مطابق من غير لقطة تكلفة، فتكلفة وربح البنود مخفيين
              بدل ما يتحسبوا بصفر.
            </p>
          ) : null}
          {Math.abs(matchedDifference) >= 0.01 ? (
            <p className="panel mt-3 p-4 text-sm">
              الفرق بين إجمالي الفواتير ({money(salesTotal)}) وقيمة بنود الفلتر ({money(matchedTotal)}) ={" "}
              <b>{money(matchedDifference)}</b>. الفرق ده كاش فواتير فيها بنود تانية مش من الفلتر، فما ينفعش تقرأه
              على إنه مبيعات الستايل ده.
            </p>
          ) : (
            <p className="muted mt-2 text-xs">
              إجمالي الفواتير وقيمة بنود الفلتر متساويين هنا، يعني كل الفواتير في الفترة كل بنودها من الفلتر.
            </p>
          )}
        </div>
      ) : null}

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {metric("إجمالي الخصومات", discountTotal)}
        {canSeeProfit ? (
          <>
            {canShowProfit ? (
              <>
                {metric("تكلفة البضاعة المباعة", Number(raw.cogs_total || 0))}
                {metric("مجمل الربح", Number(raw.gross_profit || 0))}
              </>
            ) : (
              <div className="panel p-5 sm:col-span-2">
                <p className="font-bold text-amber-900">لا يمكن اعتماد الربح لهذه الفترة بعد</p>
                <p className="muted mt-2 text-sm">
                  توجد {missingCostSnapshots.toLocaleString("ar-EG")} بنود بيع بدون لقطة تكلفة تاريخية. تم إخفاء مجمل الربح وصافي التشغيل حتى تكتمل بيانات التكلفة بدل احتسابها بصفر.
                </p>
              </div>
            )}
            {metric("المصروفات المسجلة", Number(raw.expenses_total || 0))}
            {canShowProfit
              ? metric("صافي تشغيلي تقديري", Number(raw.net_profit || 0), "المبيعات بعد الخصم − تكلفة البضاعة − المصروفات المسجلة. لا يشمل التزامات أو ضرائب غير مدخلة.")
              : null}
          </>
        ) : (
          <div className="panel p-5 sm:col-span-1">
            <p className="font-bold text-emerald-950">بيانات الربحية محمية</p>
            <p className="muted mt-2 text-sm">
              يظهر لك ملخص المبيعات والتحصيل والمتبقي فقط. تكلفة البضاعة والمصروفات والربح متاحة لحساب Admin فقط.
            </p>
          </div>
        )}
      </div>

      <div className="panel table-wrap mt-6 p-4">
        <h3 className="mb-3 font-black">الفواتير خلال الفترة</h3>
        <table>
          <thead>
            <tr>
              <th>رقم الفاتورة</th>
              <th>التاريخ</th>
              <th>الخصم</th>
              <th>الإجمالي</th>
              <th>المدفوع</th>
              <th>المتبقي</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            {(sales || []).map((sale) => (
              <tr key={sale.id}>
                <td>{sale.invoice_number}</td>
                <td>{cairoDateTime(sale.created_at)}</td>
                <td>{money(Number(sale.discount_amount))}</td>
                <td>{money(Number(sale.total))}</td>
                <td>{money(Number(sale.paid))}</td>
                <td>{money(Number(sale.due))}</td>
                <td>{sale.status === "void" ? "ملغاة" : "مكتملة"}</td>
              </tr>
            ))}
            {!sales?.length ? (
              <tr><td colSpan={7} className="py-6 text-center muted">لا توجد فواتير خلال هذه الفترة.</td></tr>
            ) : null}
          </tbody>
        </table>
        <p className="muted mt-3 text-xs">
          يعرض الجدول آخر 50 فاتورة فقط؛ مؤشرات الإجماليات محسوبة من قاعدة البيانات على كامل الفترة المحددة.
        </p>
      </div>
    </Shell>
  );
}
