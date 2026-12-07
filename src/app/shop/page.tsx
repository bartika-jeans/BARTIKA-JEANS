import Link from "next/link";
import Image from "next/image";
import { createClient } from "@/lib/supabase/server";
import { StorefrontClient } from "./storefront-client";
import { BRAND_LOGO_URL } from "@/lib/brand";

export const revalidate = 60;

export default async function PublicShop() {
  const supabase = await createClient();
  const [
    { data: catalog, error },
    { data: settings },
    { data: shippingOptions, error: shippingError },
    { data: checkoutSettings },
  ] = await Promise.all([
    supabase.rpc("get_public_catalog"),
    supabase.rpc("get_public_store_settings").maybeSingle(),
    supabase.rpc("get_public_shipping_options"),
    supabase.rpc("get_public_checkout_settings").maybeSingle(),
  ]);
  if (error) throw new Error("تعذر تحميل المنتجات المتاحة: " + error.message);
  if (shippingError) throw new Error("تعذر تحميل خيارات الشحن: " + shippingError.message);

  return (
    <main className="min-h-screen">
      <header className="border-b border-gold-400/60 bg-emerald-950 px-4 py-5 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <Link href="/shop" className="flex items-center gap-3">
            {BRAND_LOGO_URL ? <Image src={BRAND_LOGO_URL} alt="BARTIKA" width={48} height={48} unoptimized className="brand-logo-frame h-14 w-14 rounded-xl object-contain p-1" /> : <span className="text-3xl">👖</span>}
            <span><b className="block text-xl tracking-widest">{settings?.store_name || "BARTIKA JEANS"}</b><small className="text-emerald-200">{settings?.store_name_ar || "بارتيكا جينز"}</small></span>
          </Link>
          <nav className="flex flex-wrap gap-3 text-sm text-emerald-100">
            {settings?.phone ? <a href={"tel:" + settings.phone}>اتصل بنا</a> : null}
            {settings?.whatsapp_url ? <a href={settings.whatsapp_url} target="_blank" rel="noreferrer">واتساب</a> : null}
            <Link href="/links">روابطنا</Link>
            {/* Staff reach the admin sign-in by opening /login directly; the shop never links to it. */}
          </nav>
        </div>
      </header>
      <section className="brand-hero px-4 py-14 text-center text-white">
        <p className="text-sm font-bold tracking-[.25em] text-gold-300">BARTIKA JEANS</p>
        <h1 className="mt-3 text-3xl font-black sm:text-5xl">ستايلك يبدأ من هنا</h1>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-7 text-emerald-100">اكتشف تشكيلتنا من الجينز والملابس الرجالي، واختر المقاس واللون المناسبين واطلب بسهولة.</p>
      </section>
      <div className="mx-auto max-w-7xl px-4 py-8">
        <StorefrontClient
          catalog={(catalog || []) as never}
          shippingOptions={(shippingOptions || []) as never}
          depositPercent={Number((checkoutSettings as { deposit_percent?: number } | null)?.deposit_percent || 0)}
          depositMinimum={Number((checkoutSettings as { deposit_minimum?: number } | null)?.deposit_minimum || 0)}
        />
      </div>
      <footer className="mt-12 bg-emerald-950 px-4 py-8 text-center text-sm text-emerald-100">
        <b className="text-white">{settings?.store_name || "BARTIKA JEANS"}</b>
        {settings?.address ? <p className="mt-2">{settings.address}</p> : null}
        <div className="mt-3 flex justify-center gap-4">
          {settings?.facebook_url ? <a href={settings.facebook_url}>Facebook</a> : null}
          {settings?.instagram_url ? <a href={settings.instagram_url}>Instagram</a> : null}
          {settings?.tiktok_url ? <a href={settings.tiktok_url}>TikTok</a> : null}
        </div>
      </footer>
    </main>
  );
}
