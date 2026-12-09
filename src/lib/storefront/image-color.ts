/** A gallery photo, optionally tied to one colour of the model. */
export type ProductPhoto = { url: string; color: string | null };

const norm = (value: string | null | undefined) => (value || "").trim().toLocaleLowerCase("ar");

/**
 * The photo to show for a chosen colour: the first photo bound to that colour, otherwise the
 * first photo of the gallery, otherwise the product's main image. Never invents a photo, so a
 * colour added before its photos exist still renders something real.
 */
export function pickPhoto(
  photos: ProductPhoto[],
  color: string | null | undefined,
  main: string | null,
): string | null {
  const wanted = norm(color);
  if (wanted) {
    const bound = photos.find((photo) => photo.url && norm(photo.color) === wanted);
    if (bound) return bound.url;
  }
  const first = photos.find((photo) => Boolean(photo.url));
  return first ? first.url : main;
}

/** Every colour that either has stock or has a photo, in the order the product lists them. */
export function colourChoices(colors: string[], photos: ProductPhoto[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const color of [...colors, ...photos.map((photo) => photo.color || "")]) {
    const trimmed = (color || "").trim();
    if (!trimmed) continue;
    const key = norm(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

/**
 * The colour a product page opens on: the colour of the first gallery photo, so the shopper sees
 * the same photo the store listed first. Falls back to the first colour the product offers.
 */
export function defaultColour(photos: ProductPhoto[], colors: string[]): string {
  const choices = colourChoices(colors, photos);
  const firstPhotoColour = photos.find((photo) => photo.url && photo.color)?.color || "";
  const wanted = norm(firstPhotoColour);
  if (wanted) {
    const match = choices.find((choice) => norm(choice) === wanted);
    if (match) return match;
  }
  return choices[0] || "";
}
