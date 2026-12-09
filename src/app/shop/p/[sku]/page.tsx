import Link from "next/link";
import { money } from "@/lib/money";
import { notFound } from "next/navigation";
import { colorsOf, loadColourCodes, loadProduct, loadProductImages, orderableVariants, sizesOf } from "@/lib/storefront/catalog";
import { StoreHeader } from "@/components/store-header";
import { mapsHref, socialLinks } from "@/lib/storefront/social";
import { BRAND_LOGO_URL } from "@/lib/brand";
import { ProductPurchase } from "./purchase";
import { loadWhatsappNumber, productAskLink, whatsappOrderLink, loadWhatsappUrl, loadPublicSettings} from "@/lib/storefront/contact";
import { publicSiteUrl } from "@/lib/receipt-config";
import { loadVideos } from "@/lib/storefront/videos";
import { StoreVideos } from "@/components/store-videos";

export const revalidate = 60;

export default async function ProductPage({ params }: { params: Promise<{ sku: string }> }) {
  const { sku } = await params;
  const product = await loadProduct(sku);
  if (!product) notFound();

  const photos = await loadProductImages(product.id);
  const codes = await loadColourCodes(product.id);
  const videos = await loadVideos(product.id);
  const colors = colorsOf(product);
  const sizes = sizesOf(product);
  // The store never states availability: every model can be ordered and the shop confirms by phone.
  const status = "متاح للطلب";
  const settings = await loadPublicSettings();
  // The owner's own WhatsApp line, with the model already written into the message.
  // Names the product and carries its link; never a guessed size, because the size is the
  // customer's choice and a wrong guess makes the shop answer the wrong question.
  const whatsapp =
    productAskLink(await loadWhatsappNumber(), product.name, await publicSiteUrl(`/shop/p/${product.sku}`)) ||
    whatsappOrderLink(await loadWhatsappUrl(), `عايز أطلب ${product.name}`);

  return (
    <main className="min-h-screen bg-[#faf8f4] pb-16">
      <StoreHeader logo={BRAND_LOGO_URL} social={socialLinks(settings)} maps={mapsHref(settings)} />
      <div className="mx-auto max-w-3xl px-4 pt-4">
        <Link href="/shop" className="text-sm font-bold text-emerald-800">
          → رجوع للمتجر
        </Link>
        <ProductPurchase
          sku={product.sku}
          name={product.name}
          price={product.price}
          main={product.image}
          photos={photos}
          colors={colors}
          codes={codes}
          variants={orderableVariants(product)}
        />
        <StoreVideos videos={videos} title="فيديو المنتج" />
        <p className="mt-5 text-xs font-bold tracking-[.2em] text-gold-700">{product.category}</p>
        <h1 className="mt-1 text-2xl font-black text-emerald-950">{product.name}</h1>
        {product.nameEn ? <p className="mt-1 text-sm text-emerald-900/60">{product.nameEn}</p> : null}
        <p className="mt-3 text-2xl font-black text-emerald-950">{money(product.price)}</p>
        <p className="mt-1 text-sm text-emerald-900/70">
          {colors.length ? `اللون: ${colors.join(" · ")}` : null}
          {sizes.length ? ` · المقاسات: ${sizes.join(" · ")}` : null}
        </p>
        <p className="mt-1 text-sm font-bold text-emerald-800">{status}</p>
        {whatsapp ? (
          <a
            href={whatsapp}
            target="_blank"
            rel="noreferrer"
            className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-emerald-900/15 bg-white px-4 py-3.5 text-base font-black text-emerald-900"
          >
            اسأل عن المنتج على واتساب
          </a>
        ) : null}
      </div>
    </main>
  );
}
