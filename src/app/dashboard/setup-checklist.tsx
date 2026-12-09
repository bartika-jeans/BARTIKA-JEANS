import Link from "next/link";
import { arabicDigits } from "@/lib/date-input";

export type ChecklistItem = { key: string; title: string; hint: string; done: boolean; href: string; action: string };

/**
 * The first-run card. It shows what is still missing for the shop to be usable and disappears the
 * moment nothing is, so the admin home stays a dashboard and not a permanent checklist.
 */
export function SetupChecklist({ items }: { items: ChecklistItem[] }) {
  const done = items.filter((item) => item.done).length;
  if (done === items.length) return null;
  return (
    <section className="panel mb-6 border-r-4 border-amber-400 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-black">خطوات تجهيز المحل</h3>
        <span className="muted text-sm">
          خلص {arabicDigits(String(done))} من {arabicDigits(String(items.length))}
        </span>
      </div>
      <ul className="mt-3 space-y-2">
        {items.map((item) => (
          <li
            key={item.key}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2"
          >
            <span className="flex items-center gap-2 text-sm">
              <span aria-hidden className={item.done ? "text-emerald-700" : "text-slate-400"}>
                {item.done ? "✔" : "○"}
              </span>
              <b className={item.done ? "text-emerald-900" : "text-emerald-950"}>{item.title}</b>
              <span className="muted">— {item.hint}</span>
            </span>
            {item.done ? (
              <span className="text-xs font-bold text-emerald-700">تم</span>
            ) : (
              <Link className="btn btn-gold text-xs" href={item.href}>
                {item.action}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
