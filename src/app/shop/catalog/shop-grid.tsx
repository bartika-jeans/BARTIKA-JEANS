"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { money } from "@/lib/money";
import type { CatalogProduct } from "@/lib/storefront/catalog";
import { productAskLink } from "@/lib/storefront/whatsapp";
import { sizedImage } from "@/lib/cloudinary-image";

type Sort = "newest" | "cheap" | "expensive";
type Filters = { category: string; color: string; size: string; price: string };

const EMPTY: Filters = { category: "", color: "", size: "", price: "" };

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const ar = (n: number) => String(n).replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]);

/** "500-700" -> true when the price sits in the band; the last band is open-ended. */
function inBand(price: number, band: string): boolean {
  if (!band) return true;
  const [low, high] = band.split("-").map(Number);
  return price >= low && (Number.isNaN(high) || price < high);
}

export function ShopGrid({
  catalog,
  whatsappNumber,
  siteBase,
}: {
  catalog: CatalogProduct[];
  whatsappNumber: string | null;
  siteBase: string;
}) {
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [open, setOpen] = useState(false);
  const [sort, setSort] = useState<Sort>("newest");

  const categories = useMemo(
    () => Array.from(new Set(catalog.map((p) => p.category))).filter(Boolean),
    [catalog],
  );
  const colors = useMemo(
    () =>
      Array.from(new Set(catalog.flatMap((p) => p.variants.map((v) => v.color)))).filter(
        (c): c is string => Boolean(c),
      ),
    [catalog],
  );
  const sizes = useMemo(() => {
    const all = catalog.flatMap((p) => p.variants.map((v) => v.size)).filter((s): s is string => Boolean(s));
    return Array.from(new Set(all)).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  }, [catalog]);

  const priceBands = useMemo(() => {
    const bands = ["0-500", "500-700", "700-900", "900-"];
    return bands
      .filter((band) => catalog.some((product) => inBand(product.price, band)))
      .map((band) => {
        const [low, high] = band.split("-");
        const label = !Number(high) ? `أكثر من ${ar(Number(low))}` : Number(low) === 0 ? `أقل من ${ar(Number(high))}` : `${ar(Number(low))}–${ar(Number(high))}`;
        return { band, label };
      });
  }, [catalog]);

  const shown = useMemo(() => {
    const filtered = catalog.filter((product) => {
      if (applied.category && product.category !== applied.category) return false;
      if (applied.color && !product.variants.some((v) => v.color === applied.color && v.availability !== "out")) return false;
      if (applied.size && !product.variants.some((v) => v.size === applied.size && v.availability !== "out")) return false;
      if (applied.price && !inBand(product.price, applied.price)) return false;
      return true;
    });
    if (sort === "cheap") return [...filtered].sort((a, b) => a.price - b.price);
    if (sort === "expensive") return [...filtered].sort((a, b) => b.price - a.price);
    return filtered;
  }, [catalog, applied, sort]);

  const activeCount = [applied.category, applied.color, applied.size, applied.price].filter(Boolean).length;

  function toggle(key: keyof Filters, value: string) {
    setDraft((current) => ({ ...current, [key]: current[key] === value ? "" : value }));
  }

  function apply() {
    setApplied(draft);
    setOpen(false);
  }

  function clear() {
    setDraft(EMPTY);
    setApplied(EMPTY);
  }

  const chip = (active: boolean) =>
    `min-h-11 rounded-full border px-4 py-2.5 text-sm font-bold ${
      active ? "border-emerald-900 bg-emerald-900 text-white" : "border-emerald-950/15 bg-white text-emerald-950"
    }`;

  const row = (label: string, key: keyof Filters, values: string[]) => (
    <div>
      <p className="text-xs font-black text-emerald-900/60">{label}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={chip(!draft[key])} onClick={() => setDraft((c) => ({ ...c, [key]: "" }))}>
          الكل
        </button>
        {values.map((value) => (
          <button key={value} type="button" className={chip(draft[key] === value)} onClick={() => toggle(key, value)}>
            {value}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <>
      <div className="sticky top-[57px] z-10 -mx-4 mt-4 flex items-center gap-2 border-b border-emerald-950/10 bg-[#faf8f4]/95 px-4 py-3 backdrop-blur">
        <button
          type="button"
          onClick={() => {
            setDraft(applied);
            setOpen(true);
          }}
          className="flex items-center gap-2 rounded-xl border border-emerald-950/15 bg-white px-4 py-2.5 text-sm font-bold text-emerald-950"
        >
          فلترة
          {activeCount ? (
            <span className="rounded-full bg-emerald-900 px-2 py-0.5 text-[10px] font-black text-white">{activeCount}</span>
          ) : null}
        </button>
        <select
          className="ms-auto rounded-xl border border-emerald-950/15 bg-white px-3 py-2.5 text-sm font-bold text-emerald-950"
          value={sort}
          onChange={(event) => setSort(event.target.value as Sort)}
        >
          <option value="newest">الأحدث</option>
          <option value="cheap">الأرخص</option>
          <option value="expensive">الأغلى</option>
        </select>
      </div>

      <p className="mt-3 text-sm text-emerald-900/60">{shown.length} موديل</p>

      {activeCount ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {(["category", "color", "size", "price"] as const).map((key) =>
            applied[key] ? (
              <button
                key={key}
                type="button"
                onClick={() => {
                  const next = { ...applied, [key]: "" };
                  setApplied(next);
                  setDraft(next);
                }}
                className="rounded-full bg-emerald-900/10 px-3 py-1.5 text-xs font-bold text-emerald-900"
              >
                {key === "price" ? (priceBands.find((b) => b.band === applied.price)?.label ?? applied[key]) : applied[key]} ✕
              </button>
            ) : null,
          )}
          <button type="button" onClick={clear} className="text-xs font-bold text-red-700">
            مسح الكل
          </button>
        </div>
      ) : null}

      <section className="mt-5 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-6 lg:grid-cols-4">
        {shown.map((product) => {
          const ask = productAskLink(whatsappNumber, product.name, `${siteBase.replace(/\/+$/, "")}/shop/p/${product.sku}`);
          return (
          <div key={product.id}>
          <Link href={`/shop/p/${product.sku}`} className="group block">
            <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-white shadow-[0_1px_2px_rgba(3,20,11,.06)]">
              {product.image ? (
                <Image
                  src={sizedImage(product.image, 600)}
                  alt={product.name}
                  fill
                  sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                  className="object-cover transition duration-500 group-hover:scale-[1.03]"
                  unoptimized
                />
              ) : (
                <div className="grid h-full w-full place-items-center bg-emerald-950/[.06] text-3xl font-black text-emerald-900/25">
                  {product.name.slice(0, 1)}
                </div>
              )}
            </div>
            <h2 className="mt-3 text-sm font-bold text-emerald-950">{product.name}</h2>
            <p className="mt-1 text-sm font-black text-gold-700">{money(product.price)}</p>
          </Link>
          {ask ? (
            <a
              href={ask}
              target="_blank"
              rel="noreferrer"
              aria-label={`اسأل عن ${product.name} على واتساب`}
              className="mt-2 flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-900/15 bg-white px-3 py-2 text-xs font-bold text-emerald-900"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true">
                <path d="M12.04 2C6.6 2 2.2 6.4 2.2 11.84c0 1.74.46 3.44 1.32 4.94L2 22l5.34-1.4a9.8 9.8 0 0 0 4.7 1.2h.01c5.43 0 9.84-4.4 9.84-9.84C21.89 6.4 17.48 2 12.04 2Zm0 17.96a8.1 8.1 0 0 1-4.13-1.13l-.3-.18-3.07.8.82-3-.19-.31a8.1 8.1 0 0 1-1.24-4.3c0-4.51 3.67-8.18 8.19-8.18 2.19 0 4.24.85 5.79 2.4a8.13 8.13 0 0 1 2.39 5.79c0 4.52-3.67 8.19-8.18 8.19Zm4.5-6.13c-.25-.12-1.46-.72-1.69-.8-.23-.09-.4-.13-.56.12-.17.25-.64.8-.79.96-.14.17-.29.19-.54.06-.25-.12-1.04-.38-1.98-1.22-.73-.65-1.22-1.46-1.37-1.71-.14-.25-.01-.39.11-.51.11-.11.25-.29.37-.44.12-.14.17-.25.25-.41.08-.17.04-.31-.02-.44-.06-.12-.56-1.35-.77-1.85-.2-.48-.41-.42-.56-.42h-.48c-.17 0-.44.06-.67.31-.23.25-.87.85-.87 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.74 2.65 4.22 3.72.59.25 1.05.4 1.41.52.59.19 1.13.16 1.56.1.47-.07 1.46-.6 1.67-1.18.21-.58.21-1.07.14-1.18-.06-.1-.23-.17-.48-.29Z" />
              </svg>
              اسأل على واتساب
            </a>
          ) : null}
          </div>
          );
        })}
      </section>
      {!shown.length ? <p className="mt-10 text-center text-sm text-emerald-900/60">مفيش موديلات بالمواصفات دي</p> : null}

      {open ? (
        <div className="fixed inset-0 z-40 flex items-end sm:items-center sm:justify-center">
          <button type="button" aria-label="إغلاق" className="absolute inset-0 bg-emerald-950/40" onClick={() => setOpen(false)} />
          <div className="relative w-full rounded-t-3xl bg-[#faf8f4] p-5 pb-6 shadow-xl sm:max-w-lg sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black text-emerald-950">فلترة</h2>
              <button type="button" onClick={() => setOpen(false)} className="text-sm font-bold text-emerald-900/60">
                إغلاق
              </button>
            </div>
            <div className="mt-4 max-h-[55vh] space-y-5 overflow-y-auto">
              {row("القسم", "category", categories)}
              {row("اللون", "color", colors)}
              {row("المقاس", "size", sizes)}
              {priceBands.length > 1 ? (
                <div>
                  <p className="text-xs font-black text-emerald-900/60">السعر</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" className={chip(!draft.price)} onClick={() => setDraft((c) => ({ ...c, price: "" }))}>
                      الكل
                    </button>
                    {priceBands.map(({ band, label }) => (
                      <button
                        key={band}
                        type="button"
                        className={chip(draft.price === band)}
                        onClick={() => setDraft((c) => ({ ...c, price: c.price === band ? "" : band }))}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={clear} className="rounded-xl border border-emerald-950/15 px-4 py-3 text-sm font-bold text-emerald-950">
                مسح
              </button>
              <button type="button" onClick={apply} className="flex-1 rounded-xl bg-emerald-900 py-3 text-sm font-black text-white">
                عرض النتائج
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
