"use client";

import { printAfterReady } from "@/lib/print-ready";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildReceiptHtml,
  rasterizeReceiptHtml,
  RECEIPT_WIDTH_PX,
  type ThermalReceipt,
  type ThermalReceiptOpts,
  type ThermalReceiptStore,
} from "@/lib/thermal-receipt";

/** The shop prints 80mm rolls only: there is one format and no size picker. */
export type PrintFormat = "t80";

// The thermal driver defines its own roll width and cut length, so only the margin is set here.
function applyFormat() {
  document.body.dataset.print = "t80";
  let style = document.getElementById("bartika-page-size");
  if (!style) {
    style = document.createElement("style");
    style.id = "bartika-page-size";
    document.head.appendChild(style);
  }
  style.textContent = "@page { margin: 0; }";
}

export function PrintButton({
  receipt,
  store,
  opts,
}: {
  receipt?: ThermalReceipt;
  store?: ThermalReceiptStore;
  opts?: ThermalReceiptOpts;
}) {
  const autoPrinted = useRef(false);

  // Thermal receipts print as an image so Arabic data (product/customer names) survives the
  // printer driver, which has no Arabic code page.
  const printThermal = useCallback(async () => {
    const target = document.getElementById("thermal-raster");
    if (target && receipt) {
      // The QR codes are already rendered on the page; reuse their markup (POS does the same).
      const withQrs: ThermalReceiptStore = {
        ...(store || {}),
        qr_links_svg: document.getElementById("invoice-qr-links")?.innerHTML || "",
        qr_map_svg: document.getElementById("invoice-qr-map")?.innerHTML || "",
      };
      const html = buildReceiptHtml(receipt, withQrs, "", opts || {});
      const dataUrl = await rasterizeReceiptHtml(html, RECEIPT_WIDTH_PX, 4);
      target.innerHTML = dataUrl
        ? `<img src="${dataUrl}" alt="" style="width:100%;display:block" />`
        : `<div style="direction:ltr;font-family:Arial,Tahoma,sans-serif;font-size:11px;line-height:1.45;color:#000">${html}</div>`;
    }
    // A blank page comes from printing before the raster is painted: print only after the image
    // has decoded and the fonts are ready.
    await printAfterReady(target && receipt ? target : null, () => window.print());
  }, [receipt, store, opts]);

  const [printing, setPrinting] = useState(false);

  async function print() {
    if (printing) return;
    setPrinting(true);
    try {
      applyFormat();
      await printThermal();
    } finally {
      setPrinting(false);
    }
  }

  useEffect(() => {
    applyFormat();

    const wantsAutoPrint = new URLSearchParams(window.location.search).get("autoprint") === "1";
    if (wantsAutoPrint && !autoPrinted.current) {
      autoPrinted.current = true;
      // Wait for logo and QR to render so the receipt is not printed half empty.
      const timer = window.setTimeout(() => void printThermal(), 800);
      return () => window.clearTimeout(timer);
    }
  }, [printThermal]);

  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <button type="button" className="btn btn-primary text-sm" onClick={print} disabled={printing}>
        {printing ? "جارٍ تجهيز الإيصال…" : "طباعة الفاتورة"}
      </button>
    </div>
  );
}

/** Print target for the rasterized thermal receipt: filled by PrintButton just before printing. */
export function ThermalRasterTarget() {
  return <div id="thermal-raster" aria-hidden="true" />;
}
