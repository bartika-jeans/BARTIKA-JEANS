import Link from "next/link";
import Image from "next/image";
import type { SocialLink } from "@/lib/storefront/social";

/** One glyph per platform, drawn inline so the row needs no icon package and no extra request. */
const ICONS: Record<string, string> = {
  facebook_url:
    "M13.5 9H15V6.5h-1.5C11.6 6.5 11 7.8 11 9.2V11H9v2.5h2V21h2.5v-7.5H15L15.5 11h-2V9.6c0-.4.2-.6.5-.6Z",
  instagram_url:
    "M12 8.5A3.5 3.5 0 1 0 15.5 12A3.5 3.5 0 0 0 12 8.5Zm0 5.5a2 2 0 1 1 2-2a2 2 0 0 1-2 2Zm4.5-6.6a.9.9 0 1 1-.9-.9a.9.9 0 0 1 .9.9ZM12 4.6c1.9 0 2.2 0 3 .1a4 4 0 0 1 1.5.3a2.6 2.6 0 0 1 1.5 1.5a4 4 0 0 1 .3 1.5c0 .8.1 1.1.1 3s0 2.2-.1 3a4 4 0 0 1-.3 1.5a2.6 2.6 0 0 1-1.5 1.5a4 4 0 0 1-1.5.3c-.8 0-1.1.1-3 .1s-2.2 0-3-.1a4 4 0 0 1-1.5-.3a2.6 2.6 0 0 1-1.5-1.5a4 4 0 0 1-.3-1.5c0-.8-.1-1.1-.1-3s0-2.2.1-3a4 4 0 0 1 .3-1.5A2.6 2.6 0 0 1 7.5 5a4 4 0 0 1 1.5-.3c.8 0 1.1-.1 3-.1Z",
  tiktok_url:
    "M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64c.3 0 .59.05.86.14V9.4a6.33 6.33 0 0 0-1-.08A6.34 6.34 0 0 0 5 20.71a6.34 6.34 0 0 0 10.86-4.43V8.71a8.28 8.28 0 0 0 4.84 1.55V6.81a4.86 4.86 0 0 1-1.11-.12Z",
  youtube_url:
    "M21 8.4a2.4 2.4 0 0 0-1.7-1.7C17.8 6.3 12 6.3 12 6.3s-5.8 0-7.3.4A2.4 2.4 0 0 0 3 8.4A25 25 0 0 0 2.7 12A25 25 0 0 0 3 15.6a2.4 2.4 0 0 0 1.7 1.7c1.5.4 7.3.4 7.3.4s5.8 0 7.3-.4a2.4 2.4 0 0 0 1.7-1.7A25 25 0 0 0 21.3 12A25 25 0 0 0 21 8.4ZM10.4 14.7V9.3L14.9 12Z",
  telegram_url: "M20.5 5.3 3.9 11.6c-.9.3-.9 1.2 0 1.5l3.9 1.3 1.5 4.6c.2.7 1 .8 1.5.3l2.1-2 3.9 2.9c.6.4 1.4.1 1.6-.7l2.6-13c.2-.9-.6-1.5-1.5-1.2Zm-4 4-5.6 5.1-.3 3-1.1-3.4 7-4.7Z",
  x_url: "M17.5 4h2.8l-6.1 7 6.7 9h-5.2l-4-5.4L6.9 20H4l6.4-7.3L4 4h5.3l3.7 5 4.5-5Zm-1 14.4h1.5L8.4 5.5H6.8l9.7 12.9Z",
  maps: "M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 14.5 9A2.5 2.5 0 0 1 12 11.5Z",
};

export function StoreHeader({
  logo,
  social = [],
  maps = null,
}: {
  logo: string;
  social?: SocialLink[];
  maps?: string | null;
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-emerald-950/10 bg-[#faf8f4]/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-2">
        <Link href="/" className="flex min-h-11 items-center gap-2">
          {logo ? (
            <Image src={logo} alt="BARTIKA" width={40} height={40} unoptimized className="h-10 w-10 rounded-lg object-contain" />
          ) : null}
          <span className="text-sm font-black tracking-[.2em] text-emerald-950">BARTIKA</span>
        </Link>
        <nav className="flex items-center gap-1 text-sm font-bold text-emerald-900">
          <Link href="/" className="flex min-h-11 items-center px-2">الرئيسية</Link>
          <Link href="/shop/catalog" className="flex min-h-11 items-center px-2">المتجر</Link>
          <Link href="/shop/cart" className="flex min-h-11 items-center px-2">السلة</Link>
        </nav>
      </div>
      {social.length || maps ? (
        <div className="border-t border-emerald-950/10">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-1 px-4 py-0.5">
            {social.map((link) => (
              <a
                key={link.key}
                href={link.href}
                target="_blank"
                rel="noreferrer"
                aria-label={link.label}
                title={link.label}
                className="flex h-11 w-11 items-center justify-center rounded-full text-emerald-900 active:bg-emerald-900/5"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
                  <path d={ICONS[link.key] ?? ICONS.maps} />
                </svg>
              </a>
            ))}
            {maps ? (
              <a
                href={maps}
                target="_blank"
                rel="noreferrer"
                aria-label="موقع المحل على خرائط جوجل"
                title="موقع المحل على خرائط جوجل"
                className="flex h-11 w-11 items-center justify-center rounded-full text-emerald-900 active:bg-emerald-900/5"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
                  <path d={ICONS.maps} />
                </svg>
              </a>
            ) : null}
          </div>
        </div>
      ) : null}
    </header>
  );
}
