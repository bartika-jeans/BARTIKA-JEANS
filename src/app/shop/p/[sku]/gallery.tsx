"use client";

import Image from "next/image";
import { sizedImage } from "@/lib/cloudinary-image";
import { pickPhoto, type ProductPhoto } from "@/lib/storefront/image-color";

/**
 * The product photos, with the colours of the model as chips. Picking a colour shows the photo
 * that the admin bound to it; a colour without its own photo keeps the gallery's first photo.
 */
export function ProductGallery({
  main,
  photos,
  colors,
  alt,
  color,
  onColor,
}: {
  main: string | null;
  photos: ProductPhoto[];
  colors: string[];
  alt: string;
  color: string | null;
  onColor: (next: string) => void;
}) {
  const active = pickPhoto(photos, color, main);
  const thumbs = photos.filter((photo) => photo.url);
  if (!active) return <div className="mt-3 aspect-[3/4] rounded-2xl bg-white" />;

  return (
    <div className="mt-3">
      <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-white">
        <Image
          key={active}
          src={sizedImage(active, 900)}
          alt={color ? `${alt} - ${color}` : alt}
          fill
          sizes="100vw"
          className="object-cover"
          unoptimized
          priority
        />
      </div>
      {colors.length ? (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="اللون">
          {colors.map((option) => {
            const chosen = (color || "").trim().toLocaleLowerCase("ar") === option.trim().toLocaleLowerCase("ar");
            return (
              <button
                key={option}
                type="button"
                onClick={() => onColor(option)}
                aria-pressed={chosen}
                className={`rounded-xl border px-3 py-2 text-sm font-bold ${
                  chosen
                    ? "border-emerald-900 bg-emerald-950 text-white"
                    : "border-emerald-900/20 bg-white text-emerald-900"
                }`}
              >
                {option}
              </button>
            );
          })}
        </div>
      ) : null}
      {thumbs.length > 1 ? (
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {thumbs.map((photo) => (
            <span
              key={photo.url}
              className={`relative h-20 w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-white ${
                photo.url === active ? "border-emerald-900" : "border-transparent"
              }`}
            >
              <Image src={sizedImage(photo.url, 160)} alt="" fill sizes="64px" className="object-cover" unoptimized />
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
