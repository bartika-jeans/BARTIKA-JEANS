"use client";

import { useEffect, useState } from "react";

type Desktop = { saveDailyReport?: (day: string) => Promise<{ ok: boolean; folder?: string; files?: string[]; error?: string }> };

export function SavePanel({ day }: { day: string }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [desktop, setDesktop] = useState<Desktop | undefined>(undefined);
  useEffect(() => {
    setDesktop((window as unknown as { bartikaDesktop?: Desktop }).bartikaDesktop);
  }, []);

  async function saveLocal() {
    if (!desktop?.saveDailyReport) return;
    setBusy(true);
    setMsg("جارٍ الحفظ...");
    try {
      const r = await desktop.saveDailyReport(day);
      setMsg(r.ok ? `تم الحفظ في ${r.folder}` : "تعذر الحفظ: " + (r.error || ""));
    } catch (e) {
      setMsg("تعذر الحفظ: " + (e instanceof Error ? e.message : ""));
    } finally {
      setBusy(false);
    }
  }

  async function saveCloud() {
    setBusy(true);
    setMsg("جارٍ الرفع إلى Cloudinary (خاص)...");
    try {
      const res = await fetch(`/api/reports/cloud?day=${day}`, { method: "POST" });
      const j = (await res.json()) as { ok?: boolean; error?: string; failed?: string[]; uploaded?: unknown[] };
      setMsg(j.ok ? `تم رفع ${j.uploaded?.length ?? 0} ملف خاص على Cloudinary` : "تعذر الرفع: " + (j.error || j.failed?.join(" | ") || res.status));
    } catch (e) {
      setMsg("تعذر الرفع: " + (e instanceof Error ? e.message : ""));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="no-print panel mb-5 space-y-3 p-5">
      <h3 className="font-black">النسخة اليومية الكاملة (كل نشاط المحل)</h3>
      <p className="muted text-sm leading-6">
        ملف Excel لهذا اليوم، وسجل تراكمي كامل يتجدد يوميًا، وتقرير PDF شامل (فواتير، مدفوعات، حركة المخزون، نواقص، موردين، مصروفات، استبدال، خزينة). تحتوي على بيانات عملاء فلا تشاركها.
      </p>
      <div className="flex flex-wrap gap-2">
        <a className="btn btn-gold text-sm" href={`/api/reports/export?kind=day&day=${day}`} download>Excel لهذا اليوم</a>
        <a className="btn border text-sm" href="/api/reports/export?kind=running" download>السجل التراكمي (Excel)</a>
        <Link2 day={day} />
        <button className="btn border text-sm" type="button" disabled={busy} onClick={saveCloud}>حفظ نسخة خاصة على Cloudinary الآن</button>
        {desktop?.saveDailyReport ? (
          <button className="btn btn-primary text-sm" type="button" disabled={busy} onClick={saveLocal}>حفظ في Documents\BARTIKA-Backups الآن</button>
        ) : null}
      </div>
      {msg ? <p className="text-sm font-bold">{msg}</p> : null}
    </section>
  );
}

function Link2({ day }: { day: string }) {
  return <a className="btn border text-sm" href={`/reports/daily/full?day=${day}`}>التقرير الكامل (PDF بالطباعة)</a>;
}
