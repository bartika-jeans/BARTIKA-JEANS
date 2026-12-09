import { loadCatalog } from "@/lib/storefront/catalog";
import { loadWhatsappNumber, loadPublicSettings} from "@/lib/storefront/contact";
import { publicSiteUrl } from "@/lib/receipt-config";
import { BRAND_LOGO_URL } from "@/lib/brand";
import { StoreHeader } from "@/components/store-header";
import { mapsHref, socialLinks } from "@/lib/storefront/social";
import { ShopGrid } from "./shop-grid";

export const revalidate = 60;

export default async function ShopPage() {
  const [catalog, whatsappNumber, settings] = await Promise.all([loadCatalog(), loadWhatsappNumber(), loadPublicSettings()]);
  return (
    <main className="min-h-screen bg-[#faf8f4] pb-16">
      <StoreHeader logo={BRAND_LOGO_URL} social={socialLinks(settings)} maps={mapsHref(settings)} />
      <div className="mx-auto max-w-6xl px-4 pt-6">
        <h1 className="text-2xl font-black text-emerald-950">المتجر</h1>
        <ShopGrid catalog={catalog} whatsappNumber={whatsappNumber} siteBase={await publicSiteUrl("")} />
      </div>
    </main>
  );
}
