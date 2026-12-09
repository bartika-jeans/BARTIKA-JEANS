import Link from "next/link";
import { money } from "@/lib/money";
import { arabicDigits } from "@/lib/date-input";
import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { PasswordRecoveryForm } from "@/app/password-recovery-form";
import { ActionForm } from "@/components/action-form";
import { openCashSession, closeCashSession } from "@/app/actions";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const query = await searchParams;
  const recoveryCode = typeof query.code === "string" ? query.code : "";
  if (recoveryCode) return <PasswordRecoveryForm code={recoveryCode} />;

  const { supabase, user, profile } = await getSessionContext();
  // The dashboard is the admin entry point: signed-out visitors go to the admin login, never
  // to the storefront (the Windows and Android apps open here on first launch).
  if (!user) redirect("/login");
  if (!profile?.is_active) redirect("/login");

  const admin = profile.role === "admin";
  const [sales, products, stock] = await Promise.all([
    supabase.from("sales").select("id,total,created_at,status").gte("created_at",new Date(new Date().setHours(0,0,0,0)).toISOString()).neq("status","void"),
    supabase.from("products").select("id",{count:"exact",head:true}).eq("is_active",true),
    supabase.from("inventory").select("quantity"),
  ]);
  // The drawer is the one thing an admin needs to see and control the moment they land here.
  const { data: openShift } = await supabase
    .from("cash_sessions")
    .select("id,opening_cash,expected_cash,opened_at")
    .eq("seller_id", user.id)
    .eq("status", "open")
    .maybeSingle();
  const queryError = sales.error || products.error || stock.error;
  if (queryError) throw new Error("تعذر تحميل مؤشرات لوحة التحكم: " + queryError.message);
  const total = (sales.data || []).reduce((sum,row)=>sum+Number(row.total),0);
  const quantity = (stock.data || []).reduce((sum,row)=>sum+Number(row.quantity),0);
  const moneyValue = money(total);

  return (
    <Shell user={user.email || "مستخدم"} role={profile.role} credit>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-2xl font-black">لوحة التحكم</h2><p className="muted mt-1">ملخص حركة المحل اليوم</p></div>
        <Link className="btn btn-primary" href="/pos">＋ فاتورة جديدة</Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat title="مبيعات اليوم" value={moneyValue}/>
        <Stat title="فواتير اليوم" value={arabicDigits(String(sales.data?.length||0))}/>
        <Stat title="الأصناف النشطة" value={arabicDigits(String(products.count||0))}/>
        <Stat title="إجمالي القطع بالمخزون" value={arabicDigits(String(quantity))}/>
      </div>
      <div className="panel mt-6 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-black">وردية الدرج</h3>
            {openShift ? (
              <p className="muted mt-1 text-sm">
                مفتوحة من {new Date(openShift.opened_at).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}
                {" · "}المتوقع في الدرج {money(Number(openShift.expected_cash ?? openShift.opening_cash))}
              </p>
            ) : (
              <p className="muted mt-1 text-sm">مفيش وردية مفتوحة. افتح وردية قبل أي تحصيل نقدية.</p>
            )}
          </div>
          <Link className="btn border text-sm" href="/cash">تفاصيل الدرج</Link>
        </div>

        {openShift ? (
          <ActionForm action={closeCashSession} className="mt-4 flex flex-wrap items-end gap-3">
            <input type="hidden" name="session_id" value={openShift.id} />
            <label className="text-sm font-bold">
              النقدية الفعلية في الدرج (ج.م)
              <input className="field mt-1 w-40" name="counted_cash" type="number" min="0" step="0.01" required dir="ltr" />
            </label>
            <button className="btn btn-primary text-sm">إغلاق الوردية</button>
            <p className="muted w-full text-xs">الإغلاق بيحسب الفرق بين المتوقع والفعلي. لو عايز تغيّر الوردية، اقفلها وافتح واحدة جديدة.</p>
          </ActionForm>
        ) : (
          <ActionForm action={openCashSession} className="mt-4 flex flex-wrap items-end gap-3">
            <label className="text-sm font-bold">
              رصيد بداية الوردية (ج.م)
              <input className="field mt-1 w-40" name="opening_cash" type="number" min="0" step="0.01" defaultValue={0} required dir="ltr" />
            </label>
            <button className="btn btn-primary text-sm">فتح وردية</button>
          </ActionForm>
        )}
      </div>

      {admin ? <div className="panel mt-6 p-5">
        <h3 className="mb-3 font-black">تنبيه إداري</h3>
        <p className="text-sm leading-7 text-slate-600">تكلفة البضاعة والأرباح تظهر للأدمن فقط. لا يتم احتساب صافي الربح حتى تسجيل تكاليف الشراء والمصروفات بصورة صحيحة.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link className="btn btn-primary" href="/products">إدارة المنتجات</Link>
          <Link className="btn border bg-white" href="/inventory">فتح الجرد والمخزون</Link>
          <Link className="btn border" href="/online-orders">طلبات المتجر الإلكتروني</Link>
        </div>
      </div> : null}
      <div className="panel mt-6 p-5">
        <h3 className="mb-4 font-black">روابط سريعة</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <Quick href="/pos" title="بدء البيع" desc="باركود وفاتورة ودفع"/>
          <Quick href="/products" title="إضافة صنف" desc="الموديلات والمقاسات والألوان"/>
          <Quick href="/reports" title="التقارير" desc="متابعة المبيعات والأداء"/>
        </div>
      </div>
    </Shell>
  );
}
function Stat({title,value}:{title:string;value:string}) { return <div className="panel p-5"><p className="muted text-sm">{title}</p><p className="mt-3 text-2xl font-black text-emerald-950">{value}</p></div>; }
function Quick({href,title,desc}:{href:string;title:string;desc:string}) { return <Link href={href} className="rounded-xl border border-slate-100 p-4 hover:border-amber-400"><b>{title}</b><p className="muted mt-1 text-sm">{desc}</p></Link>; }
