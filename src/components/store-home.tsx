import Link from "next/link";
import Image from "next/image";
import { BRAND_LOGO_URL } from "@/lib/brand";
import { loadCatalog } from "@/lib/storefront/catalog";
import { loadVideos } from "@/lib/storefront/videos";
import { StoreVideos } from "@/components/store-videos";
import { StoreHeader } from "@/components/store-header";
import { mapsHref, socialLinks } from "@/lib/storefront/social";
import { money } from "@/lib/money";
import { loadWhatsappNumber, loadPublicSettings} from "@/lib/storefront/contact";
import { productAskLink } from "@/lib/storefront/whatsapp";
import { publicSiteUrl } from "@/lib/receipt-config";
import { sizedImage } from "@/lib/cloudinary-image";

export const revalidate = 60;

export async function StoreHome() {
  const catalog = await loadCatalog();
  const videos = await loadVideos();
  const whatsappNumber = await loadWhatsappNumber();
  const settings = await loadPublicSettings();
  const siteBase = await publicSiteUrl("");
  // The hero must always show a photo: the first product that has one.
  const hero = catalog.find((product) => product.image) ?? catalog[0];
  // Rows instead of one grid: what just arrived, what is cheap enough to move, and the bigger sizes.
  const rows = [
    { title: "أحدث الموديلات", href: "/shop/catalog", products: catalog.slice(0, 4) },
    { title: "تحت ٦٠٠ ج.م", href: "/shop/catalog", products: catalog.filter((product) => product.price <= 600).slice(0, 4) },
    {
      title: "مقاسات كبيرة",
      href: "/shop/catalog",
      products: catalog.filter((product) => product.variants.some((variant) => Number(variant.size) >= 40)).slice(0, 4),
    },
  ].filter((row) => row.products.length > 0);
  const maps = mapsHref(settings);

  return (
    <main className="min-h-screen bg-[#faf8f4] pb-16">
      <StoreHeader logo={BRAND_LOGO_URL} social={socialLinks(settings)} maps={maps} />

      {hero ? (
        <section className="relative">
          <Link href={`/shop/p/${hero.sku}`} className="block">
            <div className="relative aspect-[4/5] w-full overflow-hidden bg-emerald-950 sm:aspect-[16/9] lg:aspect-[21/9]">
              {hero.image ? (
                <Image src={sizedImage(hero.image, 1200)} alt={hero.name} fill sizes="100vw" className="object-cover opacity-95" unoptimized priority />
              ) : (
                // A product without a photo is normal on day one. Fill the hero with a designed
                // panel instead of an empty dark rectangle: the brand mark, a soft gold glow and
                // the product name, all CSS, so nothing waits on an upload.
                <div aria-hidden className="absolute inset-0">
                  <div className="absolute inset-0 bg-[linear-gradient(140deg,#05301f_0%,#03140b_55%,#0a3a27_100%)]" />
                  <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_18%_28%,rgba(212,175,55,.34),transparent_58%)]" />
                  <div className="absolute inset-0 opacity-[.12] [background-image:repeating-linear-gradient(115deg,transparent_0_26px,#d4af37_26px_27px)]" />
                  <span className="absolute start-6 top-1/2 -translate-y-1/2 text-[clamp(2.5rem,9vw,7rem)] font-black leading-none tracking-tight text-white/10 sm:start-10">
                    BARTIKA
                  </span>
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-5 pb-6 text-white [text-shadow:0_1px_8px_rgba(0,0,0,.55)]">
                <p className="text-[10px] font-bold tracking-[.3em] text-gold-300">NEW IN</p>
                <h1 className="mt-2 text-2xl font-black">{hero.name}</h1>
                <p className="mt-1 text-sm font-bold text-gold-200">{money(hero.price)}</p>
                <span className="mt-3 inline-block rounded-xl bg-white px-4 py-2 text-sm font-black text-emerald-950">
                  شوف الموديل
                </span>
              </div>
            </div>
          </Link>
        </section>
      ) : null}

      {rows.map((row) => (
        <section key={row.title} className="px-4 pt-8">
          <div className="mx-auto flex max-w-6xl items-end justify-between">
            <h2 className="text-lg font-black text-emerald-950">{row.title}</h2>
            <Link href={row.href || "/shop/catalog"} className="text-sm font-bold text-emerald-800">
              كل الموديلات →
            </Link>
          </div>
          <div className="mx-auto mt-4 grid max-w-6xl grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-6 lg:grid-cols-4">
            {row.products.map((product) => {
              const ask = productAskLink(whatsappNumber, product.name, `${siteBase}/shop/p/${product.sku}`);
              return (
              <div key={`${row.title}-${product.id}`}>
              <Link href={`/shop/p/${product.sku}`} className="group block">
                <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-white shadow-[0_1px_2px_rgba(3,20,11,.06)]">
                  {product.image ? (
                    <Image
                      src={sizedImage(product.image, 600)}
                      alt={product.name}
                      fill
                      sizes="(max-width: 640px) 50vw, 25vw"
                      className="object-cover transition duration-500 group-hover:scale-[1.03]"
                      unoptimized
                    />
                  ) : (
                    <div className="grid h-full w-full place-items-center bg-emerald-950/[.06] text-3xl font-black text-emerald-900/25">
                      {product.name.slice(0, 1)}
                    </div>
                  )}
                </div>
                <h3 className="mt-3 text-sm font-bold text-emerald-950">{product.name}</h3>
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
                  اسأل على واتساب
                </a>
              ) : null}
              </div>
              );
            })}
          </div>
        </section>
      ))}

      <section className="mx-auto mt-10 max-w-6xl px-4">
        <div className="rounded-2xl bg-emerald-950 p-6 text-center text-white">
          <p className="text-sm font-black">استلم من الفرع أو اطلب توصيل</p>
          <p className="mt-2 text-xs leading-6 text-emerald-100">
            اختار الموديل والمقاس، ضيفه للسلة، وحدد توصيل أو حجز. الديبوزيت بيتم تأكيده بصورة الإيداع.
          </p>
          <Link href="/shop/catalog" className="mt-4 inline-block rounded-xl bg-gold-400 px-5 py-2.5 text-sm font-black text-emerald-950">
            ابدأ التسوق
          </Link>
        </div>
      </section>

      <StoreVideos videos={videos} title="فيديوهات المتجر" />

      <footer className="mx-auto mt-8 max-w-6xl px-4 pb-6">
        <div className="flex flex-wrap items-center justify-center gap-2">
          {socialLinks(settings).map((link) => (
            <a
              key={link.key}
              href={link.href}
              target="_blank"
              rel="noreferrer"
              className="rounded-full border border-emerald-900/15 bg-white px-3 py-1.5 text-xs font-bold text-emerald-900"
            >
              {link.label}
            </a>
          ))}
          {maps ? (
            <a
              href={maps}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-900/15 bg-white px-3 py-1.5 text-xs font-bold text-emerald-900"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor">
                <path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 14.5 9A2.5 2.5 0 0 1 12 11.5Z" />
              </svg>
              موقع المحل على الخريطة
            </a>
          ) : null}
        </div>
        <p className="mt-4 text-center text-xs text-slate-400">تطوير الموقع: Muhammad Alaa</p>
      </footer>
    </main>
  );
}
