"use client";

import Image from "next/image";
import { useState } from "react";
import { sizedImage } from "@/lib/cloudinary-image";

export function ProductGallery({ main, photos, alt }: { main: string | null; photos: string[]; alt: string }) {
  const all = Array.from(new Set([main, ...photos].filter((url): url is string => Boolean(url))));
  const [active, setActive] = useState(all[0] || "");
  if (!all.length) return <div className="mt-3 aspect-[3/4] rounded-2xl bg-white" />;

  return (
    <div className="mt-3">
      <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-white">
        <Image src={sizedImage(active, 900)} alt={alt} fill sizes="100vw" className="object-cover" unoptimized priority />
      </div>
      {all.length > 1 ? (
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {all.map((url) => (
            <button
              key={url}
              type="button"
              onClick={() => setActive(url)}
              aria-label="عرض الصورة"
              className={`relative h-20 w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-white ${
                url === active ? "border-emerald-900" : "border-transparent"
              }`}
            >
              <Image src={sizedImage(url, 160)} alt="" fill sizes="64px" className="object-cover" unoptimized />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
