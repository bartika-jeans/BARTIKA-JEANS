import { requireAdmin } from "@/lib/auth";
import { money } from "@/lib/money";
import { arabicDigits } from "@/lib/date-input";
import { Shell } from "@/components/shell";
import { PageHeader } from "@/components/page-header";
import { ActionForm } from "@/components/action-form";
import { createCoupon, setCouponActive } from "./actions";

export default async function Coupons() {
  const { supabase, user, profile } = await requireAdmin();

  const { data: coupons, error } = await supabase
    .from("coupons")
    .select("code,kind,value,min_total,starts_at,ends_at,max_uses,used_count,is_active,created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);

  const label = (coupon: { kind: string; value: number | string }) =>
    coupon.kind === "percent" ? `${arabicDigits(String(Number(coupon.value)))}%` : money(Number(coupon.value));

  return (
    <Shell user={user.email || ""} role={profile.role}>
      <PageHeader title="أكواد الخصم" subtitle="أكواد بتتطبق على الفاتورة، والكاشير بيكتب الكود بس" />

      <ActionForm action={createCoupon} className="panel mb-5 grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">
        <label className="text-sm">
          الكود
          <input className="field mt-1" name="code" placeholder="EID10" required />
        </label>
        <label className="text-sm">
          النوع
          <select className="field mt-1" name="kind" defaultValue="percent">
            <option value="percent">نسبة %</option>
            <option value="fixed">مبلغ ثابت</option>
          </select>
        </label>
        <label className="text-sm">
          القيمة
          <input className="field mt-1" name="value" type="number" min="0.01" step="0.01" required />
        </label>
        <label className="text-sm">
          أقل قيمة للطلب
          <input className="field mt-1" name="min_total" type="number" min="0" step="0.01" defaultValue="0" />
        </label>
        <label className="text-sm">
          يبدأ من (اختياري)
          <input className="field mt-1" name="starts_at" type="date" />
        </label>
        <label className="text-sm">
          ينتهي في (اختياري)
          <input className="field mt-1" name="ends_at" type="date" />
        </label>
        <label className="text-sm">
          أقصى عدد استخدامات (اختياري)
          <input className="field mt-1" name="max_uses" type="number" min="1" step="1" />
        </label>
        <div className="flex items-end">
          <button className="btn btn-primary w-full">إنشاء الكود</button>
        </div>
      </ActionForm>

      <div className="panel table-wrap p-4">
        <h3 className="mb-3 font-black">الأكواد</h3>
        <table>
          <thead>
            <tr>
              <th>الكود</th>
              <th>الخصم</th>
              <th>أقل طلب</th>
              <th>الفترة</th>
              <th>الاستخدام</th>
              <th>الحالة</th>
              <th>تحكم</th>
            </tr>
          </thead>
          <tbody>
            {(coupons || []).map((coupon) => (
              <tr key={coupon.code}>
                <td dir="ltr" className="font-bold">{coupon.code}</td>
                <td>{label(coupon as { kind: string; value: number | string })}</td>
                <td>{Number(coupon.min_total) > 0 ? money(Number(coupon.min_total)) : "—"}</td>
                <td>
                  {coupon.starts_at || coupon.ends_at
                    ? `${coupon.starts_at ? arabicDigits(String(coupon.starts_at)) : "…"} ← ${coupon.ends_at ? arabicDigits(String(coupon.ends_at)) : "…"}`
                    : "مفتوحة"}
                </td>
                <td>
                  {arabicDigits(String(coupon.used_count))}
                  {coupon.max_uses === null ? " / بلا حد" : ` / ${arabicDigits(String(coupon.max_uses))}`}
                </td>
                <td>{coupon.is_active ? "مفعل" : "موقوف"}</td>
                <td>
                  <ActionForm action={setCouponActive} className="flex gap-2">
                    <input type="hidden" name="code" value={coupon.code} />
                    <input type="hidden" name="active" value={coupon.is_active ? "0" : "1"} />
                    <button className="btn btn-gold">{coupon.is_active ? "إيقاف" : "تفعيل"}</button>
                  </ActionForm>
                </td>
              </tr>
            ))}
            {(coupons || []).length === 0 ? (
              <tr>
                <td colSpan={7} className="muted text-center">مفيش أكواد لسه.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
