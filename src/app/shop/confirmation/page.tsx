import Link from "next/link";
import { money } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { DepositForm } from "./deposit-form";

export const dynamic = "force-dynamic";

export default async function OrderConfirmation({
  searchParams,
}: {
  searchParams: Promise<{
    order?: string;
    dep?: string;
    tot?: string;
    pct?: string;
    key?: string;
    submitted?: string;
    proof?: string;
  }>;
}) {
  const params = await searchParams;
  const number = params.order && /^\d+$/.test(params.order) ? params.order : null;
  const deposit = Number(params.dep || 0);
  const depositPercent = Number(params.pct || 0);
  const orderTotal = Number(params.tot || 0);
  const key = params.key && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.key)
    ? params.key
    : null;
  const submitted = params.submitted === "1";
  const proofFailed = params.proof === "0";
  const showDeposit = deposit > 0 && key !== null;

  let instapayIpa: string | null = null;
  let instapayUrl: string | null = null;
  // The deposit sentence is built from the same settings the amount is calculated from, never
  // from a number typed into the copy: if the owner changes the percentage or the minimum, the
  // sentence stays true without anyone editing a string.
  let settingsPercent: number | null = null;
  let settingsMinimum: number | null = null;
  try {
    const supabase = await createClient();
    const [{ data: instapay }, { data: checkout }] = await Promise.all([
      supabase.rpc("get_public_instapay_settings").maybeSingle(),
      supabase.rpc("get_public_checkout_settings").maybeSingle(),
    ]);
    const row = instapay as { instapay_ipa?: string | null; instapay_url?: string | null } | null;
    instapayIpa = row?.instapay_ipa || null;
    instapayUrl = row?.instapay_url || null;
    const depositRow = checkout as { deposit_percent?: number | string | null; deposit_minimum?: number | string | null } | null;
    const pct = Number(depositRow?.deposit_percent);
    const min = Number(depositRow?.deposit_minimum);
    settingsPercent = Number.isFinite(pct) && pct > 0 ? pct : null;
    settingsMinimum = Number.isFinite(min) && min > 0 ? min : null;
  } catch {
    instapayIpa = null;
    instapayUrl = null;
  }
  const shownPercent = settingsPercent ?? depositPercent;
  const shownMinimum = settingsMinimum;
  const depositLabel =
    shownPercent > 0 && shownMinimum
      ? `قيمة العربون (${shownPercent}% بحد أدنى ${money(shownMinimum)})`
      : shownPercent > 0
        ? `قيمة العربون (${shownPercent}%)`
        : "قيمة العربون";

  return (
    <main className="flex min-h-screen items-start justify-center bg-slate-50 p-4 py-10">
      <section className="panel w-full max-w-lg p-8 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-3xl">✓</div>
        <h1 className="mt-4 text-2xl font-black">تم استلام طلبك</h1>
        {number ? <p className="mt-3 text-lg">رقم الطلب: <b className="text-emerald-900" dir="ltr">#{number}</b></p> : null}
        <p className="muted mt-3 text-sm leading-7">
          طلبك الآن قيد المراجعة. سيتواصل معك فريق BARTIKA لتأكيد المقاسات والتوفر وطريقة الاستلام. لا يتم تحصيل أي مبلغ
          من خلال هذه الصفحة.
        </p>

        {showDeposit ? (
          <div className="mt-6 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-right">
            <h2 className="text-base font-black text-amber-950">العربون المطلوب لتأكيد الطلب</h2>
            <div className="mt-2 flex justify-between text-sm">
              <span>{depositLabel}</span>
              <b>{money(deposit)}</b>
            </div>
            {orderTotal > deposit ? (
              <div className="mt-1 flex justify-between text-sm">
                <span>المتبقي عند الاستلام</span>
                <b>{money(Math.round((orderTotal - deposit) * 100) / 100)}</b>
              </div>
            ) : null}
            <p className="muted mt-2 text-[11px] leading-5">
              حوّل العربون على InstaPay ثم أدخل رقم عملية التحويل أو أرفق صورة الإيصال. يبقى الطلب محجوزًا حتى تأكيد
              المتجر للتحويل، وإن لم يصل التحويل يُلغى الحجز تلقائيًا وتعود الكميات للمخزون.
            </p>
            {instapayIpa || instapayUrl ? (
              <div className="mt-3 rounded-xl bg-white p-3 text-sm">
                <p className="muted text-xs">تحويل InstaPay إلى</p>
                {instapayIpa ? <p className="mt-1 text-base font-black" dir="ltr">{instapayIpa}</p> : null}
                {instapayUrl ? (
                  <a href={instapayUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-bold text-emerald-800 underline">
                    فتح رابط الدفع InstaPay
                  </a>
                ) : null}
              </div>
            ) : (
              <p className="mt-3 rounded-xl bg-white p-3 text-xs leading-5">
                لم يُسجل حساب InstaPay بعد. تواصل مع المتجر هاتفيًا أو على واتساب لتأكيد العربون.
              </p>
            )}

            {submitted ? (
              <>
                <p className="mt-3 rounded-xl bg-emerald-100 p-3 text-sm font-bold text-emerald-900">
                  تم إرسال بيانات التحويل. سنراجعها ونؤكد العربون، وستبقى الكميات محجوزة حتى ذلك الحين.
                </p>
                {proofFailed ? (
                  <p className="mt-2 rounded-xl bg-amber-100 p-3 text-xs font-bold leading-6 text-amber-900">
                    رقم التحويل وصل، لكن صورة الإيصال لم تُرفع. ابعتها على واتساب المتجر أو أعد تحميل الصفحة وارفعها تاني.
                  </p>
                ) : null}
              </>
            ) : (
              <DepositForm idempotencyKey={key} orderNumber={number || ""} deposit={deposit} total={orderTotal} />
            )}
          </div>
        ) : null}

        <Link href="/shop" className="btn btn-primary mt-6 inline-block">العودة للمتجر</Link>
      </section>
    </main>
  );
}
