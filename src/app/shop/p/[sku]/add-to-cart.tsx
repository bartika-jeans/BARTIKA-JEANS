"use client";

import { useState } from "react";
import Link from "next/link";
import type { CatalogVariant } from "@/lib/storefront/catalog";

export const CART_KEY = "bartika_cart_v1";

export type CartLine = {
  variantId: string;
  sku: string;
  name: string;
  size: string | null;
  color: string | null;
  price: number;
  image: string | null;
  quantity: number;
};

export function readCart(): CartLine[] {
  try {
    const raw = localStorage.getItem(CART_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as CartLine[]) : [];
  } catch {
    return [];
  }
}

export function writeCart(lines: CartLine[]) {
  localStorage.setItem(CART_KEY, JSON.stringify(lines));
}

export function AddToCart({
  sku,
  name,
  price,
  image,
  color,
  variants,
  modelCode,
}: {
  sku: string;
  name: string;
  price: number;
  image: string | null;
  color?: string | null;
  variants: CatalogVariant[];
  modelCode?: string | null;
}) {
  const [selected, setSelected] = useState<string>("");
  const [message, setMessage] = useState("");

  // The size list belongs to the chosen colour; a colour with no variants of its own falls back
  // to every size so the shopper is never stuck on an empty list.
  const pool = color
    ? variants.filter((v) => (v.color || "").trim().toLocaleLowerCase("ar") === color.trim().toLocaleLowerCase("ar"))
    : variants;
  const usable = pool.length ? pool : variants;
  const sizes = Array.from(new Set(usable.map((v) => v.size).filter((s): s is string => Boolean(s)))).sort(
    (a, b) => Number(a) - Number(b) || a.localeCompare(b),
  );
  // Every size stays orderable: the shop confirms availability with the customer, so the store
  // never shows an out-of-stock state and never blocks a size.
  const sizeOptions = sizes.map((size) => ({
    size,
    variant: usable.find((v) => v.size === size),
  }));

  function add() {
    const variant = variants.find((v) => v.id === selected);
    if (!variant) {
      setMessage("اختر المقاس الأول");
      return;
    }
    const lines = readCart();
    const existing = lines.find((line) => line.variantId === variant.id);
    if (existing) existing.quantity = Math.min(existing.quantity + 1, 10);
    else
      lines.push({
        variantId: variant.id,
        sku,
        name,
        size: variant.size,
        color: variant.color,
        price,
        image,
        quantity: 1,
      });
    writeCart(lines);
    setMessage("تمت الإضافة للسلة");
  }

  return (
    <div className="mt-6 rounded-2xl bg-white p-4 shadow-[0_1px_2px_rgba(3,20,11,.06)]">
      <p className="text-sm font-bold text-emerald-950">اختر المقاس</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {sizeOptions.map(({ size, variant }) => (
          <button
            key={size}
            type="button"
            onClick={() => {
              setSelected(variant?.id || "");
              setMessage("");
            }}
            className={`min-h-11 min-w-14 rounded-xl border px-4 py-2.5 text-base font-bold ${
              variant && selected === variant.id
                ? "border-emerald-900 bg-emerald-900 text-white"
                : "border-emerald-950/15 text-emerald-950"
            }`}
          >
            {size}
          </button>
        ))}
      </div>
      <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-center text-xs font-bold text-emerald-900">
        فريقنا بيتواصل معاك لتأكيد المقاس والتوفر قبل التسليم.
      </p>
      <button type="button" onClick={add} className="mt-4 min-h-12 w-full rounded-xl bg-emerald-900 py-3.5 text-base font-black text-white">
        أضف للسلة
      </button>
      {message ? (
        <p className="mt-2 text-center text-sm font-bold text-emerald-800">
          {message} —{" "}
          <Link href="/shop/cart" className="underline">
            افتح السلة
          </Link>
        </p>
      ) : null}
      <p className="mt-2 text-center text-xs text-emerald-900/50">كود الموديل {modelCode || sku}</p>
    </div>
  );
}
