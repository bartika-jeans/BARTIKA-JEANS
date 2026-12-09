/**
 * A blank receipt on paper is a timing bug, not a layout bug.
 *
 * The invoice prints the 80mm receipt as a raster image inside #thermal-raster, then calls
 * window.print(). If the image has not decoded yet, the print engine lays out an empty box and the
 * paper comes out white. Everything that must be painted has to be awaited first: the raster's
 * decode, and the fonts, which change the metrics of the text around it.
 */
type Decodable = { decode?: () => Promise<void>; complete?: boolean; addEventListener?: (t: string, fn: () => void) => void };

export async function waitForPrintReady(root: ParentNode | null | undefined): Promise<void> {
  const image = root?.querySelector?.("img") as (HTMLImageElement & Decodable) | null;
  if (image) {
    if (typeof image.decode === "function") {
      try {
        await image.decode();
      } catch {
        await new Promise<void>((resolve) => {
          if (image.complete) resolve();
          else image.addEventListener?.("load", () => resolve());
          image.addEventListener?.("error", () => resolve());
        });
      }
    } else if (!image.complete) {
      await new Promise<void>((resolve) => {
        image.addEventListener?.("load", () => resolve());
        image.addEventListener?.("error", () => resolve());
      });
    }
  }
  const fonts = (globalThis as { document?: Document }).document?.fonts;
  if (fonts?.ready) await fonts.ready;
}

/**
 * Runs the print only once everything that must be painted is ready. Kept separate from the
 * component so the ordering can be tested: a print that fires before the raster decodes is the
 * blank-page bug.
 */
export async function printAfterReady(
  root: ParentNode | null | undefined,
  doPrint: () => void,
): Promise<void> {
  await waitForPrintReady(root);
  doPrint();
}
