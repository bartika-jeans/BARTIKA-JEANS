import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { mapsHref } from "@/lib/storefront/social";
import { Shell } from "@/components/shell";
import POSClient from "./pos-client";
import { parseReceiptConfig } from "@/lib/receipt-config";
import { storeAddress } from "@/lib/brand";

export default async function POS() {
  const { supabase, user, profile } = await getSessionContext();
  if (!user || !profile?.is_active) redirect("/login");

  const { data, error } = await supabase
    .from("seller_catalog")
    .select("variant_id,product_id,product_name,sku,barcode,size,color,sale_price,stock")
    .order("product_name")
    .limit(500);

  if (error) throw new Error("تعذر تحميل كتالوج البيع: " + error.message);

  const catalog = (data || []).flatMap((item) => {
    if (
      !item.variant_id ||
      !item.product_name ||
      !item.sku ||
      !item.barcode ||
      item.sale_price === null ||
      item.stock === null
    ) {
      return [];
    }

    return [{
      variant_id: item.variant_id,
      product_id: item.product_id ?? null,
      product_name: item.product_name,
      sku: item.sku,
      barcode: item.barcode,
      size: item.size,
      color: item.color,
      price: Number(item.sale_price),
      stock: Number(item.stock),
    }];
  });

  const { data: openSession } = await supabase
    .from("cash_sessions")
    .select("id")
    .eq("seller_id", user.id)
    .eq("status", "open")
    .limit(1)
    .maybeSingle();

  const maxDiscount =
    profile.role === "admin" ? 100 : Number(profile.max_discount_percent || 0);

  // Store details for the offline receipt. Tolerant: any failure just means a plainer receipt.
  const { data: storeRow } = await supabase
    .from("store_settings")
    .select("store_name,store_name_ar,phone,address,exchange_days")
    .eq("id", 1)
    .maybeSingle();
  const { data: cfgRow } = await supabase.from("store_settings").select("receipt_config,maps_url,maps_lat,maps_lng,address").eq("id", 1).maybeSingle();
  const store = {
    store_name: storeRow?.store_name || "BARTIKA JEANS",
    store_name_ar: storeRow?.store_name_ar || "بارتيكا جينز",
    phone: storeRow?.phone || "",
    address: storeAddress(storeRow?.address),
    exchange_days: storeRow?.exchange_days ?? 3,
    // The shop-wide map link in settings wins, so the printed map code always opens the real pin.
    receipt_config: { ...parseReceiptConfig(cfgRow?.receipt_config), location_url: mapsHref(cfgRow) || parseReceiptConfig(cfgRow?.receipt_config).location_url },
  };

  // Cached for the offline admin page (read-only list).
  const { data: customerRows } = await supabase
    .from("customers")
    .select("id,name,phone")
    .order("created_at", { ascending: false })
    .limit(1000);
  const customers = (customerRows || []).map((c) => ({ id: String(c.id), name: c.name || "", phone: c.phone || "" }));

  return (
    <Shell user={user.email || ""} role={profile.role}>
      <POSClient catalog={catalog} maxDiscount={maxDiscount} store={store} customers={customers} cashSessionOpen={Boolean(openSession?.id)} />
    </Shell>
  );
}
