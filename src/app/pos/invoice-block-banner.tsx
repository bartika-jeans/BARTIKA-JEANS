"use client";

import { useEffect, useState } from "react";
import { blockState, type BlockState } from "@/lib/invoice-block";

/**
 * The warning that keeps the till from running dry mid-shift. It reads the block this device
 * reserved and stays out of the way unless the numbers are nearly gone. On a hosted build the
 * device route does not exist, so the fetch 404s and nothing renders.
 */
export function InvoiceBlockBanner({ refreshKey = 0 }: { refreshKey?: number }) {
  const [state, setState] = useState<BlockState | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch("/api/device/invoice-number", { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) return;
        const block = (await response.json()) as { from_no: number; to_no: number; next_no: number } | null;
        if (!cancelled) setState(blockState(block));
      } catch {
        // The banner is informational; never break the till over it.
      }
    };
    void load();
    const timer = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [refreshKey]);

  if (!state || state.level === "ok" || !state.message) return null;
  const empty = state.level === "empty";
  return (
    <div
      role="status"
      className={
        "xl:col-span-2 rounded-xl border px-4 py-3 text-sm font-bold " +
        (empty ? "border-red-300 bg-red-50 text-red-800" : "border-amber-300 bg-amber-50 text-amber-900")
      }
    >
      {state.message}
    </div>
  );
}
