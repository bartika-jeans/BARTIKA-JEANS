import { describe, expect, it, vi } from "vitest";
import { printAfterReady, waitForPrintReady } from "./print-ready";

function rootWith(img: unknown) {
  return { querySelector: () => img } as unknown as ParentNode;
}

describe("waitForPrintReady", () => {
  it("waits for the raster to decode before resolving", async () => {
    let decoded = false;
    const img = { decode: async () => { await new Promise((r) => setTimeout(r, 5)); decoded = true; } };
    await waitForPrintReady(rootWith(img));
    expect(decoded).toBe(true);
  });

  it("falls back to the load event when decode rejects and the image is not complete", async () => {
    const listeners: Record<string, () => void> = {};
    const img = {
      complete: false,
      decode: async () => { throw new Error("decode failed"); },
      addEventListener: (t: string, fn: () => void) => { listeners[t] = fn; },
    };
    const done = waitForPrintReady(rootWith(img));
    // decode rejects on a microtask, so the fallback listener is only attached after a tick
    await new Promise((r) => setTimeout(r, 0));
    listeners.load?.();
    await expect(done).resolves.toBeUndefined();
  });

  it("resolves immediately when there is nothing to wait for", async () => {
    await expect(waitForPrintReady(rootWith(null))).resolves.toBeUndefined();
  });

  it("does not print before the raster is ready", async () => {
    let release: () => void = () => {};
    const decoded = new Promise<void>((r) => { release = r; });
    const img = { decode: () => decoded };
    const order: string[] = [];
    const printing = printAfterReady(rootWith(img), () => order.push("print"));
    await new Promise((r) => setTimeout(r, 0));
    expect(order).toEqual([]);
    release();
    await printing;
    expect(order).toEqual(["print"]);
  });

  it("prints when there is no raster at all", async () => {
    let printed = false;
    await printAfterReady(rootWith(null), () => { printed = true; });
    expect(printed).toBe(true);
  });
});
