import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { cairoToday, isValidDay } from "@/lib/day-range";
import { formatDayInput, parseDayInput } from "@/lib/date-input";
import { buildDayReport, type DbClient } from "@/lib/daily-export";
import { FullReportActions } from "./actions";

export const dynamic = "force-dynamic";

// Full printable day report (all areas). The desktop app prints this page to PDF; browsers can use Print > Save as PDF.
export default async function FullDayReport({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const { supabase } = await requireAdmin();
  const q = await searchParams;
  const day = parseDayInput(q.day) ?? cairoToday();
  const report = await buildDayReport(supabase as unknown as DbClient, day);
  const shown = report.sheets.filter((s) => s.name !== "الملخص" && s.rows.length > 0);
  const empty = report.sheets.filter((s) => s.name !== "الملخص" && s.rows.length === 0).map((s) => s.name);

  return (
    <main className="mx-auto max-w-5xl bg-white p-6 text-black" id="bartika-full-report" dir="rtl">
      <style>{`
        @page { size: A4; margin: 10mm; }
        #bartika-full-report table { width: 100%; border-collapse: collapse; font-size: 10px; margin-bottom: 14px; }
        #bartika-full-report th, #bartika-full-report td { border: 1px solid #999; padding: 2px 4px; text-align: right; }
        #bartika-full-report th { background: #f9d889; }
        #bartika-full-report h2 { margin: 14px 0 6px; font-size: 14px; font-weight: 900; break-after: avoid; }
        #bartika-full-report tr { break-inside: avoid; }
        @media print { .no-print { display: none !important; } body { background: #fff !important; } }
      `}</style>
      <div className="no-print mb-4 flex flex-wrap items-end gap-3">
        <form method="get" className="flex items-end gap-2">
          <input className="field" type="text" name="day" defaultValue={formatDayInput(day)} placeholder="يوم/شهر/سنة" inputMode="numeric" dir="ltr" />
          <button className="btn btn-gold">عرض</button>
        </form>
        <FullReportActions day={day} />
        <Link className="btn" href={`/reports/daily?day=${day}`}>رجوع</Link>
      </div>
      <h1 className="text-xl font-black">بارتيكا جينز · {report.title}</h1>
      <table>
        <tbody>
          {report.summary.map((s) => (
            <tr key={s.label}>
              <th style={{ width: "50%" }}>{s.label}</th>
              <td>{s.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown.map((sheet) => (
        <section key={sheet.name}>
          <h2>{sheet.name} ({sheet.rows.length})</h2>
          <table>
            <thead>
              <tr>{sheet.headers.map((h) => <th key={h}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {sheet.rows.map((row, i) => (
                <tr key={i}>{row.map((v, j) => <td key={j}>{v === null || v === undefined ? "" : String(v)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      {empty.length ? <p className="text-[10px]">لا توجد سجلات في: {empty.join("، ")}</p> : null}
      <p className="mt-2 text-[10px]">{report.note}</p>
    </main>
  );
}
