"use client";

import { useEffect } from "react";

/** Friendly branded fallback for any server-component error (DB hiccup, bad RPC response).
    Without it Next shows a generic English production crash screen.
    After a deploy an old open tab can post a stale action id; that one recovers by itself with a
    single reload, so the customer never sees this screen for it. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    const text = `${error?.name || ""} ${error?.message || ""}`;
    const stale = /Server Action|Failed to find|NEXT_HTTP_ERROR|Unexpected end of JSON|Load failed|Failed to fetch/i.test(text);
    if (!stale) return;
    const key = "bartika.staleReloadAt";
    const last = Number(window.sessionStorage.getItem(key) || 0);
    if (Date.now() - last < 60000) return;
    window.sessionStorage.setItem(key, String(Date.now()));
    window.location.reload();
  }, [error]);

  return (
    <main dir="rtl" className="flex min-h-screen items-center justify-center bg-[#f4f8f5] p-6">
      <div className="panel w-full max-w-md p-8 text-center">
        <p className="text-4xl" aria-hidden="true">⚠️</p>
        <h1 className="mt-3 text-xl font-black text-[#073824]">حدث خطأ غير متوقع</h1>
        <p className="muted mt-2 text-sm leading-6">
          تعذّر تحميل الصفحة. جرّب إعادة المحاولة، وإذا تكرّرت المشكلة حدّث الصفحة أو سجّل دخولك من جديد.
        </p>
        <button type="button" onClick={reset} className="btn btn-primary mt-5 w-full">
          إعادة المحاولة
        </button>
      </div>
    </main>
  );
}
