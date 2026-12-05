"use client";

import { useEffect, useState } from "react";

type Status = { pending: number; online: boolean; lastOkAt: string | null; lastError: string | null };

/**
 * Device build only: shows whether the till is offline, syncing, or synced.
 * The website never renders it (NEXT_PUBLIC_DEVICE_MODE is 0 there).
 */
export function DeviceSyncBadge() {
  const enabled = process.env.NEXT_PUBLIC_DEVICE_MODE === "1";
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const read = async () => {
      try {
        const res = await fetch("/device-status", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as Status;
        if (alive) setStatus(data);
      } catch {
        if (alive) setStatus({ pending: 0, online: false, lastOkAt: null, lastError: "status unavailable" });
      }
    };
    read();
    const timer = setInterval(read, 10000);
    return () => { alive = false; clearInterval(timer); };
  }, [enabled]);

  if (!enabled) return null;

  const pending = status?.pending ?? 0;
  const online = status?.online ?? false;
  const tone = !online
    ? "bg-amber-100 text-amber-900 border-amber-300"
    : pending > 0
      ? "bg-sky-100 text-sky-900 border-sky-300"
      : "bg-emerald-100 text-emerald-900 border-emerald-300";
  const label = !online
    ? `بدون نت · ${pending} في الانتظار`
    : pending > 0
      ? `جاري المزامنة · ${pending}`
      : "متزامن";

  return (
    <div className="pointer-events-none fixed bottom-3 left-3 z-50">
      <div className={`rounded-full border px-3 py-1 text-xs font-semibold shadow-sm ${tone}`} title={status?.lastError || ""}>
        {label}
      </div>
    </div>
  );
}
