import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { ActionForm } from "@/components/action-form";
import { addLayaway } from "@/app/layaway/actions";

export default async function NewLayawayPage() {
  const { supabase, user, profile } = await requirePermission("inventory.read");
  if (profile.role !== "admin") {
    return (
      <Shell user={user.email || ""} role={profile.role}>
        <div className="panel p-6">
          <h2 className="text-xl font-black">التقسيط للإدارة</h2>
          <p className="muted mt-2">فتح طلب تقسيط أو تسجيل دفعة عليه للأدمن فقط.</p>
          <Link className="btn mt-4 inline-block" href="/layaway">
            رجوع للقائمة
          </Link>
        </div>
      </Shell>
    );
  }

  const { data: customers, error } = await supabase
    .from("customers")
    .select("id,name,phone")
    .order("name", { ascending: true })
    .limit(300);
  if (error) throw new Error(error.message);

  return (
    <Shell user={user.email || ""} role={profile.role}>
      <div className="mb-5">
        <h2 className="text-2xl font-black">طلب تقسيط جديد</h2>
        <p className="muted mt-1">
          القطع بتتحجز بالباركود، والعربون بيتسجل دفعة أولى. السعر بيتقرأ من سعر البيع المسجل على القطعة.
        </p>
      </div>

      <ActionForm action={addLayaway} className="panel grid gap-3 p-4 sm:grid-cols-2">
        <label className="grid gap-1">
          <span className="text-xs font-bold">العميل</span>
          <select className="field" name="customer_id" required defaultValue="">
            <option value="" disabled>
              اختر العميل
            </option>
            {(customers || []).map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name} — {customer.phone || "بدون رقم"}
              </option>
            ))}
          </select>
        </label>

        <label className="grid gap-1">
          <span className="text-xs font-bold">تاريخ استحقاق الباقي</span>
          <input className="field" type="date" name="due_date" required dir="ltr" />
        </label>

        <label className="grid gap-1">
          <span className="text-xs font-bold">العربون (جنيه)</span>
          <input className="field" name="deposit" inputMode="decimal" placeholder="0" defaultValue="0" />
        </label>

        <label className="grid gap-1">
          <span className="text-xs font-bold">ملاحظات</span>
          <input className="field" name="notes" placeholder="اختياري" />
        </label>

        <div className="sm:col-span-2">
          <p className="mb-2 text-xs font-bold">القطع (باركود + كمية)</p>
          <div className="grid gap-2">
            {[1, 2, 3, 4, 5].map((row) => (
              <div key={row} className="flex gap-2">
                <input className="field flex-1" name={`barcode_${row}`} placeholder="باركود القطعة" dir="ltr" />
                <input className="field w-24" name={`qty_${row}`} inputMode="numeric" placeholder="1" dir="ltr" />
              </div>
            ))}
          </div>
        </div>

        <div className="sm:col-span-2 flex items-center gap-3">
          <button className="btn btn-primary">حفظ الطلب</button>
          <Link className="btn" href="/layaway">
            إلغاء
          </Link>
        </div>
      </ActionForm>
    </Shell>
  );
}
