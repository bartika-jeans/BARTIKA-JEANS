import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { StockIn } from "./stock-in";
import { PageHeader } from "@/components/page-header";
import { reorderSuggestions } from "@/lib/reorder";

const LOW = 2; // same threshold the dashboard counts as low stock
const n = (v: number) => v.toLocaleString("ar-EG");
const AR = "٠١٢٣٤٥٦٧٨٩";
const ar = (t?: string | null) => (t ? t.replace(/[0-9]/g, (d) => AR[Number(d)]) : "—");

type Row = {
  quantity: number;
  reserved_quantity: number;
  variant: { id: string | null; barcode: string | null; size: string | null; color: string | null } | null;
  product: {
    id: string | null;
    name: string | null;
    sku: string | null;
    category: string | null;
    product_type: string | null;
    style: string | null;
    image_url: string | null;
  } | null;
};

export default async function Inventory({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; type?: string; style?: string; state?: string }>;
}) {
  const { supabase, user, profile } = await requirePermission("inventory.read");
  const params = await searchParams;
  const q = (params.q || "").trim();
  const category = (params.category || "").trim();
  const type = (params.type || "").trim();
  const style = (params.style || "").trim();
  const state = ["out", "ok"].includes(params.state || "") ? (params.state as string) : "";

  const { data, error } = await supabase
    .from("inventory")
    .select("quantity,reserved_quantity,product_variants(id,barcode,size,color,products(id,name,sku,category,product_type,style,image_url))")
    .order("updated_at", { ascending: false });

  if (error) throw new Error(error.message);

  const all: Row[] = (data || []).map((row) => {
    const variant = Array.isArray(row.product_variants) ? row.product_variants[0] : row.product_variants;
    const product = Array.isArray(variant?.products) ? variant.products[0] : variant?.products;
    return {
      quantity: Number(row.quantity || 0),
      reserved_quantity: Number(row.reserved_quantity || 0),
      variant: variant || null,
      product: product || null,
    };
  });

  const uniq = (values: (string | null | undefined)[]) =>
    Array.from(new Set(values.filter((value): value is string => Boolean(value)))).sort((a, b) =>
      a.localeCompare(b, "ar"),
    );
  const categories = uniq(all.map((row) => row.product?.category));
  const types = uniq(all.map((row) => row.product?.product_type));
  const styles = uniq(all.map((row) => row.product?.style));

  const needle = q.toLowerCase();
  const rows = all.filter((row) => {
    if (category && row.product?.category !== category) return false;
    if (type && row.product?.product_type !== type) return false;
    if (style && row.product?.style !== style) return false;
    const free = row.quantity - row.reserved_quantity;
    if (state === "out" && free > 0) return false;
    if (state === "ok" && free <= 0) return false;
    if (!needle) return true;
    const haystack = [
      row.product?.name,
      row.product?.sku,
      row.product?.style,
      row.product?.product_type,
      row.variant?.barcode,
      row.variant?.color,
      row.variant?.size,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });

  const isAdmin = profile.role === "admin";
  const hasFilter = Boolean(q || category || type || style || state);
  const freeOf = (r: Row) => Math.max(0, r.quantity - r.reserved_quantity);
  const outCount = rows.filter((r) => freeOf(r) === 0).length;
  const perProduct = new Map<string, number>();
  for (const r of rows) {
    const key = r.product?.id || r.product?.name || "";
    perProduct.set(key, (perProduct.get(key) || 0) + freeOf(r));
  }
  const lowProducts = Array.from(perProduct.values()).filter((t) => t > 0 && t <= LOW).length;
  const available = rows.reduce((sum, row) => sum + Math.max(0, row.quantity - row.reserved_quantity), 0);
  // What to buy next, per size: sold in the last 30 days minus what is on the shelf.
  const suggestions = isAdmin ? await reorderSuggestions(supabase) : [];

  return (
    <Shell user={user.email || ""} role={profile.role}>
      <PageHeader
        title="المخزون والجرد"
        subtitle="كل مقاس وكميته، والوارد، واللي ناقص"
        action={<Link href="/inventory/matrix" className="btn btn-gold text-sm">مصفوفة المقاسات والنواقص</Link>}
      />

      <div className="mb-4 grid grid-cols-3 gap-3">
        <div className="panel p-4 text-center"><div className="muted text-xs">المتاح للبيع</div><div className="text-2xl font-black">{n(available)}</div><div className="muted text-xs">قطعة</div></div>
        <div className="panel p-4 text-center"><div className="muted text-xs">موديلات إجمالي مقاساتها ٢ أو أقل</div><div className="text-2xl font-black text-amber-700">{n(lowProducts)}</div><div className="muted text-xs">موديل</div></div>
        <Link href="?state=out" className="panel p-4 text-center"><div className="muted text-xs">خلصان</div><div className="text-2xl font-black text-red-700">{n(outCount)}</div><div className="muted text-xs">صف</div></Link>
      </div>

      {isAdmin ? (
        <section className="panel mb-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-black">اقتراح طلب للمورد</h3>
            <span className="muted text-xs">اللي اتباع في آخر ٣٠ يوم ناقص اللي في المخزون، لكل مقاس</span>
          </div>
          {suggestions.length ? (
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              {suggestions.slice(0, 12).map((item) => (
                <div key={item.id} className="rounded-xl border border-[var(--bartika-line)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-black">{item.name}</span>
                    <span className="text-sm font-black text-emerald-800">{n(item.total)} قطعة</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {item.sizes.map((size) => (
                      <span key={size.size} className="rounded-full bg-emerald-900/10 px-2 py-0.5 text-xs font-bold text-emerald-900">
                        {size.size}: {n(size.suggest)}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted mt-3 text-sm">مفيش حاجة ناقصة: كل مقاس عنده قد اللي بيتباع منه في الشهر.</p>
          )}
        </section>
      ) : null}

      <form method="get" className="panel mb-4 flex flex-wrap items-end gap-3 p-4" role="search">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-sm">
          <span className="muted">بحث بالاسم أو الكود أو الباركود</span>
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="اكتب اسم الموديل أو الـSKU أو الباركود"
            className="field"
          />
        </label>
        <label className="flex min-w-[180px] flex-col gap-1 text-sm">
          <span className="muted">القسم</span>
          <select name="category" defaultValue={category} className="field">
            <option value="">كل الأقسام</option>
            {categories.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </label>
        <label className="flex min-w-[160px] flex-col gap-1 text-sm">
          <span className="muted">النوع</span>
          <select name="type" defaultValue={type} className="field">
            <option value="">كل الأنواع</option>
            {types.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </label>
        <label className="flex min-w-[160px] flex-col gap-1 text-sm">
          <span className="muted">الستايل</span>
          <select name="style" defaultValue={style} className="field">
            <option value="">كل الستايلات</option>
            {styles.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </label>
        <label className="flex min-w-[140px] flex-col gap-1 text-sm">
          <span className="muted">الحالة</span>
          <select name="state" defaultValue={state} className="field">
            <option value="">الكل</option>
            <option value="out">خلصان</option>
            <option value="ok">متوفر</option>
          </select>
        </label>
        <button type="submit" className="btn btn-primary">تطبيق</button>
        {hasFilter ? <Link href="/inventory" className="btn border border-slate-200 bg-white text-slate-700">مسح</Link> : null}
      </form>

      <p className="muted mb-3 text-sm">
        عرض {rows.length.toLocaleString("ar-EG")} من {all.length.toLocaleString("ar-EG")} صف
        {category ? ` · القسم: ${category}` : ""}
        {type ? ` · النوع: ${type}` : ""}
        {style ? ` · الستايل: ${style}` : ""}
        {q ? ` · بحث: ${q}` : ""}
        {" · "}المتاح للبيع في الصفوف المعروضة {available.toLocaleString("ar-EG")} قطعة
      </p>

      <div className="panel table-wrap p-4">
        <table>
          <thead>
            <tr>
              <th>الصورة</th>
              <th>الصنف</th>
              <th className="hidden 2xl:table-cell">القسم</th>
              <th className="hidden 2xl:table-cell">النوع</th>
              <th className="hidden 2xl:table-cell">الستايل</th>
              <th className="hidden 2xl:table-cell">SKU</th>
              <th className="hidden 2xl:table-cell">باركود</th>
              <th>المقاس</th>
              <th>اللون</th>
              <th>الرصيد الفعلي</th>
              <th>محجوز لطلبات المتجر</th>
              <th>المتاح للبيع</th>
              <th>الحالة</th>
              <th>إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const variant = row.variant;
              const product = row.product;

              return (
                <tr key={index}>
                  <td>
                    {product?.image_url ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={product.image_url} alt={product?.name || "صورة المنتج"} className="h-12 w-12 rounded-lg object-cover" />
                      </>
                    ) : "—"}
                  </td>
                  <td className="font-bold">{ar(product?.name)}</td>
                  <td className="hidden 2xl:table-cell">{product?.category || "—"}</td>
                  <td className="hidden 2xl:table-cell">{product?.product_type || "—"}</td>
                  <td className="hidden 2xl:table-cell">{product?.style || "—"}</td>
                  <td className="hidden 2xl:table-cell">{product?.sku || "—"}</td>
                  <td className="hidden 2xl:table-cell">{variant?.barcode || "—"}</td>
                  <td>{ar(variant?.size)}</td>
                  <td>{ar(variant?.color)}</td>
                  <td>{n(row.quantity)}</td>
                  <td>{n(row.reserved_quantity)}</td>
                  <td className="font-bold">{n(freeOf(row))}</td>
                  <td>
                    {freeOf(row) === 0 ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800">خلصان</span>
                      : <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">متوفر</span>}
                  </td>
                  <td>
                    <div className="flex flex-wrap items-center gap-2">
                      {isAdmin && variant?.id ? (
                        <StockIn variantId={variant.id} stock={row.quantity} label={`${product?.name || ""} ${ar(variant?.size)} ${ar(variant?.color)}`.trim()} />
                      ) : null}
                      {product?.id ? <Link href={`/products/${product.id}`} className="text-xs font-bold text-emerald-800 underline">تعديل</Link> : null}
                    </div>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={13} className="py-6 text-center">
                  مفيش صفوف مطابقة. جرب كلمة تانية أو امسح الفلتر.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <p className="muted mt-4 text-sm">
        الجرد الافتتاحي واعتماد تسويات فروق المخزون من صلاحية Admin فقط.
      </p>
    </Shell>
  );
}
