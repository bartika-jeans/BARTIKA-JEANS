import { createClient } from "@/lib/supabase/server";
import { BRAND_LOGO_URL } from "@/lib/brand";
import { StoreHeader } from "@/components/store-header";
import { CartClient } from "./cart-client";

export const dynamic = "force-dynamic";

type ShippingOption = {
  shipping_company_id: string;
  shipping_company_name: string;
  shipping_zone_id: string;
  shipping_zone_name: string;
  fee: number;
  free_shipping_threshold: number | null;
};

export default async function CartPage() {
  const supabase = await createClient();
  const [{ data: shipping }, { data: checkout }] = await Promise.all([
    supabase.rpc("get_public_shipping_options"),
    supabase.rpc("get_public_checkout_settings").maybeSingle(),
  ]);
  const depositSettings = (checkout as { deposit_percent?: number; deposit_minimum?: number } | null) || {};
  const depositPercent = Number(depositSettings.deposit_percent || 0);
  const depositMinimum = Number(depositSettings.deposit_minimum || 0);

  return (
    <main className="min-h-screen bg-[#faf8f4] pb-16">
      <StoreHeader logo={BRAND_LOGO_URL} />
      <div className="mx-auto max-w-2xl px-4 pt-6">
        <h1 className="text-2xl font-black text-emerald-950">السلة</h1>
        <CartClient
          shippingOptions={(shipping || []) as unknown as ShippingOption[]}
          depositPercent={depositPercent}
          depositMinimum={depositMinimum}
        />
      </div>
    </main>
  );
}
