"use client";

import { useEffect, useState } from "react";

export const STALE_BUILD_EVENT = "bartika:stale-build";

/**
 * Notices that this tab is running an older build than the one deployed and says so in a bar,
 * instead of letting a sale fail with a Next.js server-action error.
 */
export function StaleBuildGuard({ buildId }: { buildId: string }) {
  const [stale, setStale] = useState(false);

  useEffect(() => {
    let stopped = false;
    async function check() {
      try {
        const response = await fetch("/api/build-id", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as { id?: string };
        if (!stopped && data.id && data.id !== buildId) setStale(true);
      } catch {
        // A failed check is not proof of anything; the next one tries again.
      }
    }
    const timer = setInterval(check, 60000);
    const onFocus = () => void check();
    const onStale = () => setStale(true);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener(STALE_BUILD_EVENT, onStale);
    void check();
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener(STALE_BUILD_EVENT, onStale);
    };
  }, [buildId]);

  if (!stale) return null;
  return (
    <div className="no-print fixed inset-x-0 bottom-0 z-50 flex flex-wrap items-center justify-center gap-3 bg-amber-500 px-4 py-3 text-center text-sm font-black text-emerald-950 shadow-[0_-6px_20px_rgba(7,56,36,.18)]">
      <span>النسخة اللي على الشاشة قديمة بعد تحديث الموقع. اضغط تحديث قبل أي عملية بيع جديدة.</span>
      <button type="button" className="rounded-lg bg-emerald-950 px-4 py-2 text-white" onClick={() => window.location.reload()}>
        تحديث الآن
      </button>
    </div>
  );
}
