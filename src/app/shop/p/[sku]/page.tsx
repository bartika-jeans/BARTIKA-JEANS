import Link from "next/link";
import { money } from "@/lib/money";
import { notFound } from "next/navigation";
import { colorsOf, loadProduct, loadProductImages, sizesOf } from "@/lib/storefront/catalog";
import { StoreHeader } from "@/components/store-header";
import { BRAND_LOGO_URL } from "@/lib/brand";
import { AddToCart } from "./add-to-cart";
import { ProductGallery } from "./gallery";

export const revalidate = 60;

export default async function ProductPage({ params }: { params: Promise<{ sku: string }> }) {
  const { sku } = await params;
  const product = await loadProduct(sku);
  if (!product) notFound();

  const photos = await loadProductImages(product.id);
  const colors = colorsOf(product);
  const sizes = sizesOf(product);
  // The store never states availability: every model can be ordered and the shop confirms by phone.
  const status = "متاح للطلب";

  return (
    <main className="min-h-screen bg-[#faf8f4] pb-16">
      <StoreHeader logo={BRAND_LOGO_URL} />
      <div className="mx-auto max-w-3xl px-4 pt-4">
        <Link href="/shop" className="text-sm font-bold text-emerald-800">
          → رجوع للمتجر
        </Link>
        <ProductGallery main={product.image} photos={photos} alt={product.name} />
        <p className="mt-5 text-xs font-bold tracking-[.2em] text-gold-700">{product.category}</p>
        <h1 className="mt-1 text-2xl font-black text-emerald-950">{product.name}</h1>
        {product.nameEn ? <p className="mt-1 text-sm text-emerald-900/60">{product.nameEn}</p> : null}
        <p className="mt-3 text-2xl font-black text-emerald-950">{money(product.price)}</p>
        <p className="mt-1 text-sm text-emerald-900/70">
          {colors.length ? `اللون: ${colors.join(" · ")}` : null}
          {sizes.length ? ` · المقاسات: ${sizes.join(" · ")}` : null}
        </p>
        <p className="mt-1 text-sm font-bold text-emerald-800">{status}</p>
        <AddToCart
          sku={product.sku}
          name={product.name}
          price={product.price}
          image={product.image}
          variants={product.variants}
        />
      </div>
    </main>
  );
}
