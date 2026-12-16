"use client";

import { useState } from "react";

/**
 * The one-time enrollment code, on the machine that needs it. It is kept beside the cloud
 * settings on this disk and never shown again; the token it produces lives on this machine.
 */
export function DeviceEnrollment() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/device/enrollment", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ code }),
      });
      const body = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        bootstrap?: { loaded?: boolean; mode?: string; accountsSynced?: number; reason?: string };
      } | null;
      if (body?.ok && body.bootstrap?.mode === "accounts_only") {
        setMessage(`تم تسجيل الجهاز وتحديث ${body.bootstrap.accountsSynced || 0} حساب/حسابات دخول. بيانات المحل الحالية محفوظة كما هي. سجّل الدخول الآن.`);
      } else if (body?.ok && body.bootstrap?.loaded) {
        setMessage("تم تسجيل الجهاز وتحميل بيانات المتجر من السحابة. سجّل الدخول الآن.");
      } else if (body?.ok) {
        setMessage(`تم تسجيل الجهاز بنجاح. تحميل بيانات المتجر: ${body.bootstrap?.reason || "سيُعاد تلقائيًا"}`);
      } else {
        setMessage(body?.error || "التسجيل ما نجحش");
      }
      if (body?.ok) setCode("");
    } catch {
      setMessage("التسجيل ما نجحش. راجع الاتصال.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-3 p-4">
      <div>
        <h3 className="font-semibold">تسجيل الجهاز</h3>
        <p className="text-xs text-muted">
          الجهاز الجديد بيحتاج كود تسجيل من صاحب المحل مرة واحدة بس. بعد كده بيسجل نفسه لوحده.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="input w-64"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder="BK-XXXX-XXXX-XXXX"
          dir="ltr"
        />
        <button className="btn" type="submit" disabled={busy || !code.trim()}>
          {busy ? "جاري التسجيل..." : "تسجيل"}
        </button>
      </div>
      {message ? <p className="text-sm">{message}</p> : null}
    </form>
  );
}
