import { ActionForm } from "@/components/action-form";
import { BackupToCloudinaryButton } from "./backup-button";
import { TidyStorageButton } from "./tidy-button";
import { InvoiceBlockStatus } from "./invoice-block";
import { DeviceEnrollment } from "./device-enrollment";
import { EnrollmentCodeCard } from "./enrollment-code";
import { BRAND_LOGO_URL } from "@/lib/brand";
import Image from "next/image";
import { updateStoreSettingsSection, updateReceiptConfig, updateStoreVideo, deleteStoreVideo } from "@/app/actions";
import VideosEditor from "./videos-editor";
import { RECEIPT_TOGGLES, parseReceiptConfig } from "@/lib/receipt-config";
import { requireAdmin } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { PageHeader } from "@/components/page-header";
import { arabicDigits } from "@/lib/date-input";

export default async function Settings() {
  const { supabase, user } = await requireAdmin();

  const { data: settings, error } = await supabase
    .from("store_settings")
    .select("*")
    .eq("id", 1)
    .single();

  if (error || !settings) {
    throw new Error(error?.message || "تعذر تحميل إعدادات المتجر");
  }

  const receipt = parseReceiptConfig((settings as { receipt_config?: unknown }).receipt_config);
  const receiptColumnMissing = !("receipt_config" in settings);

  const [{ data: videoRows }, { data: productRows }] = await Promise.all([
    supabase
      .from("store_videos")
      .select("id,title,video_url,poster_url,product_id,position,is_visible")
      .order("position", { ascending: true }),
    supabase.from("products").select("id,name").order("name").limit(200),
  ]);
  const videos = videoRows || [];
  const products = (productRows || []).map((row) => ({ id: row.id, name: row.name }));
  const depositColumnMissing = !("deposit_percent" in settings);

  return (
    <Shell user={user.email || ""} role="admin">
      <PageHeader
        title="إعدادات المتجر"
        subtitle="كل قسم بيتحفظ لوحده: عدّل اللي عايزه واضغط حفظ تحته، والباقي مايتغيرش."
      />

      <div className="space-y-5">
        <ActionForm action={updateStoreSettingsSection} className="panel grid gap-4 p-5 sm:grid-cols-2">
          <div className="sm:col-span-2 flex items-center gap-4">
            {BRAND_LOGO_URL ? (
              <Image
                src={BRAND_LOGO_URL}
                alt="شعار BARTIKA JEANS"
                width={88}
                height={88}
                className="h-20 w-20 rounded-xl object-cover"
                unoptimized
              />
            ) : null}
            <div>
              <h3 className="font-black">هوية المتجر</h3>
              <p className="muted mt-1 text-sm">
                الشعار الحالي محفوظ في Cloudinary ضمن مجلد BARTIKA.
              </p>
            </div>
          </div>

          <label className="block text-sm font-bold">
            اسم المتجر بالإنجليزية
            <input className="field mt-2" name="store_name" defaultValue={settings.store_name} required maxLength={100} />
          </label>
          <label className="block text-sm font-bold">
            اسم المتجر بالعربية
            <input className="field mt-2" name="store_name_ar" defaultValue={settings.store_name_ar} required maxLength={100} />
          </label>
          <div className="sm:col-span-2">
            <button className="btn btn-primary text-sm">حفظ الهوية</button>
          </div>
        </ActionForm>

        <ActionForm action={updateStoreSettingsSection} className="panel grid gap-4 p-5 sm:grid-cols-2">
          <h3 className="font-black sm:col-span-2">بيانات التواصل والعنوان</h3>
          <label className="block text-sm font-bold">
            رقم هاتف المتجر
            <input className="field mt-2" name="phone" type="tel" dir="ltr" defaultValue={settings.phone || ""} maxLength={30} />
          </label>
          <label className="block text-sm font-bold">
            عنوان الفرع
            <input className="field mt-2" name="address" defaultValue={settings.address || ""} maxLength={250} />
          </label>
          <div className="sm:col-span-2">
            <button className="btn btn-primary text-sm">حفظ بيانات التواصل</button>
          </div>
        </ActionForm>

        <ActionForm action={updateStoreSettingsSection} className="panel grid gap-4 p-5 sm:grid-cols-2">
          <h3 className="font-black sm:col-span-2">روابط التواصل الاجتماعي</h3>
          <label className="block text-sm font-bold">
            Facebook
            <input className="field mt-2" name="facebook_url" type="url" dir="ltr" defaultValue={settings.facebook_url || ""} placeholder="https://www.facebook.com/..." />
          </label>
          <label className="block text-sm font-bold">
            Instagram
            <input className="field mt-2" name="instagram_url" type="url" dir="ltr" defaultValue={settings.instagram_url || ""} placeholder="https://www.instagram.com/..." />
          </label>
          <label className="block text-sm font-bold">
            TikTok
            <input className="field mt-2" name="tiktok_url" type="url" dir="ltr" defaultValue={settings.tiktok_url || ""} placeholder="https://www.tiktok.com/@..." />
          </label>
          <label className="block text-sm font-bold">
            رابط الموقع على الخريطة
            <input className="field mt-2" name="maps_url" type="url" dir="ltr" defaultValue={settings.maps_url || ""} placeholder="https://maps.app.goo.gl/..." />
            <span className="mt-1 block text-xs font-normal text-emerald-900/70">الصق رابط المحل من خرائط جوجل. زرار الخريطة وكارت الخريطة في QR بيفتحوا الرابط ده بالظبط.</span>
          </label>
          <label className="block text-sm font-bold">
            يوتيوب
            <input className="field mt-2" name="youtube_url" type="url" dir="ltr" defaultValue={settings.youtube_url || ""} placeholder="https://www.youtube.com/@..." />
          </label>
          <label className="block text-sm font-bold">
            تليجرام
            <input className="field mt-2" name="telegram_url" type="url" dir="ltr" defaultValue={settings.telegram_url || ""} placeholder="https://t.me/..." />
          </label>
          <label className="block text-sm font-bold">
            إكس (تويتر)
            <input className="field mt-2" name="x_url" type="url" dir="ltr" defaultValue={settings.x_url || ""} placeholder="https://x.com/..." />
          </label>
          <label className="block text-sm font-bold">
            WhatsApp
            <input className="field mt-2" name="whatsapp_url" type="url" dir="ltr" defaultValue={settings.whatsapp_url || ""} placeholder="https://wa.me/..." />
          </label>
          <label className="block text-sm font-bold">
            رقم واتساب للطلبات (بصيغة دولية أو محلية)
            <input className="field mt-2" name="whatsapp_number" dir="ltr" defaultValue={settings.whatsapp_number || ""} placeholder="01133238551 أو 201133238551" />
          </label>
          <div className="sm:col-span-2">
            <button className="btn btn-primary text-sm">حفظ الروابط</button>
          </div>
        </ActionForm>

        <ActionForm action={updateStoreSettingsSection} className="panel grid gap-4 p-5 sm:grid-cols-2">
          <h3 className="font-black sm:col-span-2">الدفع عبر InstaPay</h3>
          <label className="block text-sm font-bold">
            InstaPay IPA
            <input className="field mt-2" name="instapay_ipa" dir="ltr" defaultValue={settings.instapay_ipa || ""} placeholder="name@instapay" maxLength={120} />
          </label>
          <label className="block text-sm font-bold">
            رابط التحويل
            <input className="field mt-2" name="instapay_url" type="url" dir="ltr" defaultValue={settings.instapay_url || ""} placeholder="https://ipn.eg/..." />
          </label>
          <p className="muted text-xs sm:col-span-2">
            حفظ رابط InstaPay لا يثبت وصول التحويل. يجب مراجعة التحويل وتأكيده قبل اعتماد الطلب كمدفوع.
          </p>
          <div className="sm:col-span-2">
            <button className="btn btn-primary text-sm">حفظ بيانات InstaPay</button>
          </div>
        </ActionForm>

        <ActionForm action={updateStoreSettingsSection} className="panel grid gap-4 p-5 sm:grid-cols-2">
          <h3 className="font-black sm:col-span-2">سياسات المتجر والخصومات</h3>
          <label className="block text-sm font-bold">
            مدة الاستبدال الطوعي (بالأيام)
            <input className="field mt-2" name="exchange_days" type="number" min="0" max="30" step="1" defaultValue={settings.exchange_days} required />
          </label>
          <label className="block text-sm font-bold">
            الخصم السريع الافتراضي (%)
            <input className="field mt-2" name="quick_discount_percent" type="number" min="0" max="20" step="0.01" defaultValue={settings.quick_discount_percent} required />
          </label>
          <p className="muted text-xs leading-6 sm:col-span-2">
            مدة الاستبدال الطوعي لا تنتقص من الحقوق القانونية للمستهلك في حالة العيب أو عدم المطابقة. حدود خصم الموظفين الفردية تُدار من شاشة الموظفين وتتحقق منها قاعدة البيانات.
          </p>
          <div className="sm:col-span-2">
            <button className="btn btn-primary text-sm">حفظ السياسات</button>
          </div>
        </ActionForm>

        <ActionForm action={updateStoreSettingsSection} className="panel grid gap-4 p-5 sm:grid-cols-2">
          <h3 className="font-black sm:col-span-2">البيع الإلكتروني: العربون</h3>
          {depositColumnMissing ? (
            <p className="rounded-lg border border-amber-400 p-3 text-sm sm:col-span-2">
              حقل نسبة العربون لم يُضف لقاعدة البيانات بعد؛ الطلبات تُسجل بدون عربون. شغّل ملف SQL الخاص به من Supabase
              ثم أعد تحميل هذه الصفحة.
            </p>
          ) : (
            <label className="block text-sm font-bold">
              نسبة العربون من إجمالي الطلب (%)
              <input className="field mt-2" name="deposit_percent" type="number" min="0" max="100" step="0.01" defaultValue={Number(settings.deposit_percent || 0)} required />
              <span className="mt-3 block text-sm font-bold">الحد الأدنى للديبوزيت (ج.م)</span>
              <input className="field mt-2" name="deposit_minimum" type="number" min="0" step="0.01" defaultValue={Number(settings.deposit_minimum || 0)} />
            </label>
          )}
          <p className="muted text-xs leading-6 sm:col-span-2">
            العربون يُحسب من إجمالي الطلب شامل الشحن ويظهر للعميل قبل إرسال الطلب وعلى صفحة التأكيد مع بيانات InstaPay.
            الطلب يبقى بانتظار تحويل العربون حتى تؤكده من شاشة طلبات المتجر. القيمة 0 تعني عدم طلب أي عربون.
          </p>
          {depositColumnMissing ? null : (
            <div className="sm:col-span-2">
              <button className="btn btn-primary text-sm">حفظ العربون</button>
            </div>
          )}
        </ActionForm>
        <ActionForm action={updateStoreSettingsSection} className="panel grid gap-4 p-5 sm:grid-cols-2">
          <h3 className="font-black sm:col-span-2">نقاط الولاء</h3>
          <label className="block text-sm font-bold">
            نقاط لكل ١٠٠ ج.م من المدفوع
            <input
              className="field mt-2"
              name="loyalty_points_per_100"
              type="number"
              min="0"
              max="100"
              step="0.01"
              defaultValue={Number(settings.loyalty_points_per_100 ?? 0)}
              required
            />
          </label>
          <label className="block text-sm font-bold">
            قيمة النقطة عند الاستخدام (ج.م)
            <input
              className="field mt-2"
              name="loyalty_point_value"
              type="number"
              min="0"
              max="1000"
              step="0.01"
              defaultValue={Number(settings.loyalty_point_value ?? 0)}
              required
            />
          </label>
          <p className="muted text-xs leading-6 sm:col-span-2">
            القيمة ٠ تعني إن العميل مايكسبش نقاط لحد ما تحدد الرقمين. النقاط بتتسجل في كشف العميل وبتُستخدم في فاتورة قادمة.
          </p>
          <div className="sm:col-span-2">
            <button className="btn btn-primary text-sm">حفظ نقاط الولاء</button>
          </div>
        </ActionForm>

        <VideosEditor products={products} />

        {videos.length ? (
          <div className="panel p-5">
            <h3 className="font-black">الفيديوهات المضافة</h3>
            <p className="muted mt-1 text-sm">
              رتّب الفيديو برقم أصغر ليظهر أولًا، وامسح علامة «ظاهر» عشان تخفيه من المتجر بدون حذفه.
            </p>
            <div className="mt-4 space-y-3">
              {videos.map((video) => (
                <div key={video.id} className="rounded-xl border border-[var(--bartika-line)] p-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <video
                      src={video.video_url}
                      poster={video.poster_url || undefined}
                      className="h-20 w-32 rounded-lg bg-black object-cover"
                      muted
                      playsInline
                      preload="metadata"
                    />
                    <div className="text-xs">
                      <b>{video.title}</b>
                      <p className="muted mt-1">
                        {video.product_id ? "صفحة منتج" : "الصفحة الرئيسية"} · ترتيب {arabicDigits(String(video.position))}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_90px_auto_auto]">
                    <ActionForm action={updateStoreVideo} className="contents">
                      <input type="hidden" name="id" value={video.id} />
                      <label className="text-xs font-bold">
                        الاسم
                        <input className="field mt-1" name="title" defaultValue={video.title} maxLength={120} required />
                      </label>
                      <label className="text-xs font-bold">
                        الترتيب
                        <input className="field mt-1" name="position" type="number" defaultValue={video.position} />
                      </label>
                      <label className="flex items-center gap-2 text-xs font-bold">
                        <input type="checkbox" name="is_visible" defaultChecked={video.is_visible} />
                        ظاهر
                      </label>
                      <button className="btn border text-xs">حفظ</button>
                    </ActionForm>
                  </div>
                  <ActionForm action={deleteStoreVideo} className="mt-2">
                    <input type="hidden" name="id" value={video.id} />
                    <button className="btn border text-xs text-red-700">حذف من المتجر</button>
                  </ActionForm>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <ActionForm action={updateReceiptConfig} className="panel mt-5 space-y-4 p-5">
        <h3 className="font-black">تصميم الفاتورة / الإيصال</h3>
        {receiptColumnMissing ? (
          <p className="rounded-lg border border-amber-400 p-3 text-sm">
            عمود تصميم الفاتورة لم يُضف لقاعدة البيانات بعد؛ الفاتورة تستخدم الشكل الافتراضي. شغّل ملف SQL الخاص به من Supabase ثم احفظ هنا.
          </p>
        ) : null}
        <div className="grid gap-2 sm:grid-cols-2">
          {RECEIPT_TOGGLES.map(({ key, label }) => (
            <label key={key} className="flex items-center gap-2 text-sm font-bold">
              <input type="checkbox" name={key} defaultChecked={Boolean(receipt[key])} />
              {label}
            </label>
          ))}
        </div>
        <div className="rounded-xl border p-3">
          <p className="text-sm font-bold">مقاس ورق الطباعة</p>
          <p className="muted text-xs">80mm ثابت لكل المطبوعات: فاتورة البيع، الإيصال دون اتصال، وتقرير الإقفال. مفيش مقاس تاني تختاره.</p>
        </div>
        <label className="block text-sm font-bold">
          لغة الإيصال الحراري
          <select className="field mt-2" name="receipt_language" defaultValue={receipt.receipt_language}>
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </select>
        </label>
        <p className="muted text-xs -mt-2">الإيصال يُطبع كصورة، فتظهر العربية على الطابعة سليمة.</p>
        <label className="block text-sm font-bold">
          عنوان الفاتورة
          <input className="field mt-2" name="title" maxLength={60} defaultValue={receipt.title} />
        </label>
        <label className="block text-sm font-bold">
          نص أسفل الفاتورة
          <textarea className="field mt-2" name="footer_text" maxLength={300} rows={2} defaultValue={receipt.footer_text} />
        </label>
        <label className="block text-sm font-bold">
          رابط موقع المحل على الخريطة (يظهر في QR الفاتورة)
          <input className="field mt-2" name="location_url" type="url" dir="ltr" maxLength={300} defaultValue={receipt.location_url} placeholder="https://www.google.com/maps/..." />
        </label>
        <label className="block text-sm font-bold">
          ملاحظة إضافية
          <textarea className="field mt-2" name="extra_note" maxLength={300} rows={2} defaultValue={receipt.extra_note} />
        </label>
        <p className="muted text-xs">اسم المتجر والهاتف والعنوان والشعار تُعدَّل من الأعلى. الإجماليات والمدفوع والمتبقي تظهر دائمًا.</p>
        <button className="btn btn-primary">حفظ تصميم الفاتورة</button>
      </ActionForm>

      <section className="panel mt-5 space-y-3 p-5">
        <h3 className="font-black">نسخة احتياطية وتصدير البيانات</h3>
        <p className="muted text-sm leading-6">
          حمّل نسخة كاملة من بيانات المحل (منتجات، مخزون، مبيعات، عملاء، موردين، خزينة) كملف واحد، واحفظها خارج هذا الجهاز مثل فلاشة أو Google Drive. الملف يحتوي بيانات العملاء والمبيعات فلا تشاركه مع أحد.
        </p>
        {/* Reserved invoice numbers belong to the till machine; the hosted website has no
            device route, so the panel would only show a 404-backed "connect first" message. */}
        {process.env.DEVICE_LOCAL === "1" ? (
          <>
            <InvoiceBlockStatus />
            <DeviceEnrollment />
          </>
        ) : (
          <EnrollmentCodeCard />
        )}
        <BackupToCloudinaryButton />
        <TidyStorageButton />
        <p className="muted text-xs leading-5">النسخة على Cloudinary مضغوطة وخاصة (لا رابط عام)، ويُحتفظ بآخر 30 نسخة. حمّل النسخة المحلية أيضًا بالزر التالي.</p>
        <div className="flex flex-wrap gap-2">
          <a className="btn btn-gold text-sm" href="/api/export?format=json" download>
            تحميل نسخة احتياطية كاملة (JSON)
          </a>
          <a className="btn border text-sm" href="/api/export?format=csv&table=sales" download>
            المبيعات (Excel/CSV)
          </a>
          <a className="btn border text-sm" href="/api/export?format=csv&table=inventory" download>
            المخزون (Excel/CSV)
          </a>
          <a className="btn border text-sm" href="/api/export?format=csv&table=customers" download>
            العملاء (Excel/CSV)
          </a>
        </div>
      </section>
    </Shell>
  );
}
