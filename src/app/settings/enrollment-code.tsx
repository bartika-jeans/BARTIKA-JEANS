"use client";

import { useEffect, useState } from "react";

/**
 * The shop side of device pairing. The owner presses once, reads the code to the till, and the
 * till registers itself with it. The code is shown exactly once because only its hash is stored,
 * and issuing a new code revokes the old one on the spot.
 */
type Attempt = { at?: string; device_name?: string; outcome?: string; reason?: string | null };

export function EnrollmentCodeCard() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [activeSince, setActiveSince] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>([]);

  async function load() {
    try {
      const response = await fetch("/api/admin/device-enrollment", { credentials: "same-origin" });
      const body = (await response.json().catch(() => null)) as { active_since?: string | null; attempts?: Attempt[] } | null;
      if (body) {
        setActiveSince(body.active_since ?? null);
        setAttempts(Array.isArray(body.attempts) ? body.attempts : []);
      }
    } catch {
      /* offline: the card still works, it just cannot show the history */
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function generate() {
    setBusy(true);
    setError("");
    setCode("");
    try {
      const response = await fetch("/api/admin/device-enrollment", { method: "POST", credentials: "same-origin" });
      const body = (await response.json().catch(() => null)) as { code?: string; error?: string } | null;
      if (body?.code) {
        setCode(body.code);
        void load();
      } else {
        setError(body?.error || "تعذر إصدار كود جديد");
      }
    } catch {
      setError("تعذر إصدار كود جديد");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card space-y-3 p-4">
      <div>
        <h3 className="font-semibold">تسجيل جهاز كاشير جديد</h3>
        <p className="text-xs text-muted leading-6">
          الكاشير على جهاز ويندوز أو أندرويد بيحتاج كود مرة واحدة بس. اضغط الزرار، واقرا الكود للجهاز،
          وهو يسجل نفسه ويبدأ يبعت المخزون والفواتير لوحده. الكود بيظهر هنا مرة واحدة، والكود الجديد بيلغي القديم.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn" type="button" onClick={generate} disabled={busy}>
          {busy ? "جاري الإصدار..." : "إصدار كود تسجيل"}
        </button>
        {activeSince ? <span className="text-xs text-muted">في كود ساري من {activeSince.slice(0, 16).replace("T", " ")}</span> : null}
      </div>
      {code ? (
        <div className="rounded border border-amber-400 bg-amber-50 p-3">
          <p className="text-xs text-muted">الكود ده هيظهر مرة واحدة بس. اكتبه على الجهاز دلوقتي.</p>
          <p className="mt-1 text-2xl font-black tracking-widest" dir="ltr">{code}</p>
        </div>
      ) : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {attempts.length ? (
        <div className="text-xs text-muted">
          <p className="font-semibold">آخر محاولات التسجيل</p>
          <ul className="mt-1 space-y-1">
            {attempts.slice(0, 5).map((a, i) => (
              <li key={i} dir="auto">
                {(a.at || "").slice(0, 16).replace("T", " ")} — {a.device_name || "جهاز"} — {a.outcome || "?"}
                {a.reason ? ` (${a.reason})` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
