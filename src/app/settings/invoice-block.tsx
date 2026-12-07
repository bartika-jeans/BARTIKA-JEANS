"use client";

import { useEffect, useState } from "react";
type InvoiceBlock = { device_code: string; from_no: number; to_no: number; next_no: number };

/**
 * The reserved invoice numbers on this device, so "why am I being asked to connect"
 * always has an answer on screen instead of in a support call.
 */
export function InvoiceBlockStatus() {
  const [block, setBlock] = useState<InvoiceBlock | null>(null);
  const [device, setDevice] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/device/invoice-number", { credentials: "same-origin" });
        const current = response.ok ? ((await response.json()) as InvoiceBlock | null) : null;
        if (!cancelled) {
          setBlock(current);
          setDevice(current?.device_code || "");
        }
      } catch {
        // The status line is informational; never break settings because of it.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const remaining = block ? Math.max(0, block.to_no - (block.next_no || block.from_no) + 1) : 0;
  const used = block ? Math.max(0, (block.next_no || block.from_no) - block.from_no) : 0;

  return (
    <div className="card p-4 text-sm">
      <b>أرقام الفواتير المحجوزة على هذا الجهاز</b>
      {block ? (
        <p className="muted mt-2 leading-6">
          من {block.from_no} إلى {block.to_no} · استُخدم {used} · متبقٍ {remaining}
          <br />
          كود الجهاز: {block.device_code || device}
        </p>
      ) : (
        <p className="muted mt-2 leading-6">
          لا يوجد حجز على هذا الجهاز. اتصل بالإنترنت وافتح شاشة البيع مرة واحدة ليُحجز 500 رقم.
          <br />
          كود الجهاز: {device || "غير معروف"}
        </p>
      )}
      <p className="muted mt-2 text-xs leading-5">
        كل فاتورة تأخذ رقمها من هذا الحجز قبل أن تُطبع، فلا يتكرر رقم ولا يتغير بعد الطباعة. عند
        انتهاء الأرقام يتوقف البيع حتى تجديد الحجز بضغطة واحدة مع اتصال.
      </p>
    </div>
  );
}
