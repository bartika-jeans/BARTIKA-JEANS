"use client";

import { printAfterReady } from "@/lib/print-ready";
import { rasterizeElement } from "@/lib/thermal-receipt";

const TARGET_IDS = {
  "z-report": "bartika-z-print",
  statement: "bartika-statement-print",
} as const;

/**
 * Prints the Z-report / customer statement as an image so the shop printer
 * (no Arabic code page) renders Arabic correctly. Falls back to plain DOM
 * printing if rasterization fails.
 */
export function PrintButton({
  target = "z-report",
}: {
  target?: "z-report" | "statement";
}) {
  const print = () => {
    void (async () => {
      const node = document.getElementById(TARGET_IDS[target]);
      let container = document.getElementById("bartika-raster-print");
      if (!container) {
        container = document.createElement("div");
        container.id = "bartika-raster-print";
        container.setAttribute("aria-hidden", "true");
        document.body.appendChild(container);
      }
      const rasterWidth = target === "z-report" ? 272 : 640;
      const dataUrl = node ? await rasterizeElement(node, rasterWidth, 3) : "";
      if (dataUrl) {
        container.innerHTML = `<img src="${dataUrl}" alt="" style="width:100%;display:block" />`;
        document.body.dataset.printMode =
          target === "z-report" ? "raster-image" : "raster-image-wide";
      } else {
        container.innerHTML = "";
        document.body.dataset.printMode = target;
      }
      const done = () => {
        delete document.body.dataset.printMode;
        window.removeEventListener("afterprint", done);
      };
      window.addEventListener("afterprint", done);
      // Print only after the raster has decoded: printing first gave a blank page.
      await printAfterReady(container, () => window.print());
    })();
  };
  return (
    <button type="button" className="btn btn-primary" onClick={print}>
      طباعة
    </button>
  );
}
