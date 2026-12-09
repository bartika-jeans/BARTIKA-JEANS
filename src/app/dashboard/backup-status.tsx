import Link from "next/link";
import type { BackupSummary } from "@/lib/backup-status";

function when(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("ar-EG", { dateStyle: "medium", timeStyle: "short" });
}

/**
 * The backup card answers three questions without a support call: when did a backup last succeed,
 * can I download it, and did the last run fail. A failed run is red and named, because a backup
 * that fails quietly is worse than none at all.
 */
export function BackupStatusCard({ summary }: { summary: BackupSummary }) {
  const { lastRun, lastSuccess, failed, never } = summary;
  return (
    <section className={"panel mb-6 p-5 " + (failed ? "border-r-4 border-red-600" : "")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-black">النسخ الاحتياطي</h3>
        {lastSuccess ? (
          <a className="btn btn-gold text-sm" href="/api/backup/download">
            تنزيل آخر نسخة
          </a>
        ) : null}
      </div>

      {failed ? (
        <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-800">
          آخر محاولة نسخ فشلت ({lastRun?.stage || "غير معروف"}){lastRun?.error ? ": " + lastRun.error : "."}
          {lastSuccess ? " آخر نسخة ناجحة موجودة تحت ويمكن تنزيلها." : " مفيش نسخة ناجحة لسه."}
        </p>
      ) : null}

      {lastSuccess ? (
        <p className="muted mt-3 text-sm leading-6">
          آخر نسخة ناجحة: {when(lastSuccess.finished_at || lastSuccess.started_at)} ·{" "}
          {lastSuccess.bytes ? Math.round(lastSuccess.bytes / 1024) + " كيلوبايت" : "الحجم غير مسجل"} ·{" "}
          {lastSuccess.source === "cron" ? "تلقائية بالليل" : "يدوية"}
        </p>
      ) : (
        <p className="muted mt-3 text-sm leading-6">
          {never ? "لسه مفيش أي نسخة احتياطية اتسجلت. شغّل نسخة من الإعدادات." : "مفيش نسخة ناجحة مسجلة."}
        </p>
      )}

      <p className="muted mt-2 text-xs leading-5">
        النسخ بتتخزن خاصة على Cloudinary (مش لينك عام)، وبتتنزل من هنا بضغطة وأنت داخل كأدمن.
        {" "}
        <Link className="font-bold text-emerald-800" href="/settings">
          نسخة الآن من الإعدادات
        </Link>
      </p>
    </section>
  );
}
