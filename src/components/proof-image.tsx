"use client";

import { useEffect, useState } from "react";

/**
 * The deposit proof as the counter sees it.
 *
 * It fetches through the app's own route rather than pointing an img at it, because the route
 * answers with a plain Arabic sentence when it cannot get the picture (no internet, no proof,
 * device not registered). A bare img would show a broken box and say nothing.
 */
export function ProofImage({ orderId, alt }: { orderId: string; alt: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/deposit-proof?order=${encodeURIComponent(orderId)}`, { cache: "no-store" });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          if (!cancelled) setMessage(text.trim() || "تعذر جلب صورة الإيصال.");
          return;
        }
        const blob = await res.blob();
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      } catch {
        if (!cancelled) setMessage("مش قادر أجيب صورة الإيصال: مفيش اتصال بالإنترنت. الصورة محفوظة على السيرفر وهتظهر أول ما النت يرجع.");
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [orderId]);

  if (message) {
    return <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs font-bold text-amber-900 print:hidden">{message}</p>;
  }
  if (!src) {
    return <p className="muted mt-3 text-xs print:hidden">جارٍ تحميل صورة الإيصال…</p>;
  }
  return (
    <a href={src} target="_blank" rel="noreferrer" className="mt-3 block">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} className="max-h-72 w-auto rounded-lg border" />
      <span className="mt-2 inline-block text-xs font-bold text-emerald-800 underline print:hidden">فتح الصورة بحجمها الكامل</span>
    </a>
  );
}
