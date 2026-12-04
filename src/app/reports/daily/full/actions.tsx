"use client";

import { useEffect, useState } from "react";

type Desktop = { saveDailyReport?: (day: string) => Promise<{ ok: boolean; folder?: string; error?: string }> };

export function FullReportActions({ day }: { day: string }) {
  const [desktop, setDesktop] = useState<Desktop | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const d = (window as unknown as { bartikaDesktop?: Desktop }).bartikaDesktop;
    if (d?.saveDailyReport) setDesktop(d);
  }, []);

  async function save() {
    setMsg("جارٍ الحفظ...");
    const r = await desktop!.saveDailyReport!(day);
    setMsg(r.ok ? `تم الحفظ (PDF وExcel) في ${r.folder}` : "تعذر الحفظ: " + (r.error || ""));
  }

  return (
    <>
      {desktop ? (
        <button type="button" className="btn btn-primary" onClick={save}>حفظ PDF وExcel في Documents\BARTIKA-Backups</button>
      ) : (
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>طباعة / حفظ PDF</button>
      )}
      {msg ? <span className="text-sm font-bold">{msg}</span> : null}
    </>
  );
}
