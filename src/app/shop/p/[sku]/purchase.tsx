"use client";

import { useState } from "react";
import { codeFor } from "@/lib/storefront/colour-code";
import { AddToCart } from "./add-to-cart";
import { ProductGallery } from "./gallery";
import { colourChoices, defaultColour, pickPhoto, type ProductPhoto } from "@/lib/storefront/image-color";
import type { CatalogVariant } from "@/lib/storefront/catalog";

/** Colour is chosen once and drives both the photo and the size list, so the cart cannot
 *  end up with a colour the shopper never saw. */
export function ProductPurchase({
  sku,
  name,
  price,
  main,
  photos,
  colors,
  codes,
  variants,
}: {
  sku: string;
  name: string;
  price: number;
  main: string | null;
  photos: ProductPhoto[];
  colors: string[];
  codes: Record<string, string>;
  variants: CatalogVariant[];
}) {
  const choices = colourChoices(colors, photos);
  const [color, setColor] = useState<string>(() => defaultColour(photos, colors));
  const image = pickPhoto(photos, color, main);

  const code = codeFor(codes, color);

  return (
    <>
      <ProductGallery main={main} photos={photos} colors={choices} alt={name} color={color} onColor={setColor} />
      {code ? (
        <p className="mt-3 text-sm font-black text-emerald-900">كود الموديل {code}</p>
      ) : null}
      <AddToCart
        sku={sku}
        name={name}
        price={price}
        image={image}
        color={color || null}
        variants={variants}
      />
    </>
  );
}
