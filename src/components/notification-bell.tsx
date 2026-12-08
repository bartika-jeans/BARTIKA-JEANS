"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cairoDateTime } from "@/lib/cairo-time";
import Link from "next/link";
import { Bell, Check } from "lucide-react";

type FeedItem = {
  id: string;
  kind: "order" | "deposit";
  orderId: string;
  orderNumber: number;
  title: string;
  body: string;
  at: string;
};

type DesktopBridge = { notify?: (title: string, body: string) => void };

const SEEN_KEY = "bartika.notify.seenAt";
const POLL_MS = 30000;
const DAY_MS = 24 * 60 * 60 * 1000;

function readSeenAt() {
  try {
    const stored = window.localStorage.getItem(SEEN_KEY);
    if (stored && !Number.isNaN(new Date(stored).getTime())) return stored;
  } catch {
    /* private mode */
  }
  return new Date(Date.now() - DAY_MS).toISOString();
}

function writeSeenAt(value: string) {
  try {
    window.localStorage.setItem(SEEN_KEY, value);
  } catch {
    /* private mode */
  }
}

function chime() {
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    [880, 1174].forEach((frequency, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = frequency;
      const start = now + index * 0.18;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.2, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.45);
    });
    window.setTimeout(() => void ctx.close().catch(() => {}), 1500);
  } catch {
    /* audio unavailable */
  }
}

/**
 * Bell for the shop admin: polls for new online orders and transfer receipts, plays a short
 * chime, shows a toast, and asks the Windows app to raise a native notification when it runs
 * inside Electron. Everything the customer sends stays on the admin side.
 */
export function NotificationBell() {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [toasts, setToasts] = useState<FeedItem[]>([]);
  const known = useRef<Set<string>>(new Set());

  const poll = useCallback(async () => {
    try {
      const response = await fetch("/api/notifications/feed?since=" + encodeURIComponent(readSeenAt()), {
        cache: "no-store",
      });
      if (!response.ok) return;
      const data = (await response.json()) as { items?: FeedItem[] };
      const fresh = (data.items || []).filter((item) => !known.current.has(item.id));
      if (!fresh.length) return;
      for (const item of fresh) known.current.add(item.id);
      setItems((previous) => [...fresh, ...previous].slice(0, 30));
      setUnread((count) => count + fresh.length);
      setToasts((previous) => [...fresh, ...previous].slice(0, 3));
      chime();
      const desktop = (window as unknown as { bartikaDesktop?: DesktopBridge }).bartikaDesktop;
      for (const item of fresh) {
        try {
          desktop?.notify?.(item.title, item.body);
        } catch {
          /* bridge unavailable */
        }
      }
      const ids = new Set(fresh.map((item) => item.id));
      window.setTimeout(() => {
        setToasts((previous) => previous.filter((toast) => !ids.has(toast.id)));
      }, 12000);
    } catch {
      /* offline: the next tick retries */
    }
  }, []);

  useEffect(() => {
    void poll();
    const timer = window.setInterval(() => void poll(), POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [poll]);

  const markRead = () => {
    writeSeenAt(new Date().toISOString());
    setUnread(0);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((value) => !value);
          if (!open) markRead();
        }}
        aria-label="التنبيهات"
        className="relative flex items-center gap-2 rounded-full bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-900"
      >
        <Bell size={16} />
        التنبيهات
        {unread > 0 ? (
          <span className="absolute -top-1.5 -left-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[11px] font-black text-white">
            {unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute left-0 z-40 mt-2 w-80 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl">
          <div className="mb-2 flex items-center justify-between">
            <b className="text-sm">آخر التنبيهات</b>
            <button type="button" onClick={markRead} className="flex items-center gap-1 text-xs text-emerald-800">
              <Check size={14} /> تعليم كمقروء
            </button>
          </div>
          {items.length === 0 ? (
            <p className="muted text-xs">لا توجد تنبيهات جديدة.</p>
          ) : (
            <ul className="max-h-80 space-y-1 overflow-y-auto">
              {items.map((item) => (
                <li key={item.id}>
                  <Link
                    href="/online-orders"
                    onClick={() => setOpen(false)}
                    className="block rounded-xl px-2 py-2 hover:bg-emerald-50"
                  >
                    <span className="block text-xs font-bold">{item.title}</span>
                    <span className="muted block text-[11px]">{item.body}</span>
                    <span className="muted block text-[10px]">
                      {cairoDateTime(item.at)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link
            href="/online-orders"
            onClick={() => setOpen(false)}
            className="mt-2 block rounded-xl bg-emerald-900 px-3 py-2 text-center text-xs font-bold text-white"
          >
            فتح طلبات المتجر
          </Link>
        </div>
      ) : null}

      <div className="pointer-events-none fixed bottom-4 left-4 z-50 flex w-72 flex-col gap-2">
        {toasts.map((toast) => (
          <Link
            key={toast.id}
            href="/online-orders"
            onClick={() => setToasts((previous) => previous.filter((item) => item.id !== toast.id))}
            className="pointer-events-auto rounded-2xl border border-emerald-200 bg-white p-3 shadow-2xl"
          >
            <span className="block text-sm font-black text-emerald-900">{toast.title}</span>
            <span className="muted block text-xs">{toast.body}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
