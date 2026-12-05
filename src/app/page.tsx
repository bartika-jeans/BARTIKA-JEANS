import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { StoreHome } from "@/components/store-home";

export const dynamic = "force-dynamic";

export default async function Home() {
  // The device build is a management system: it opens on the dashboard, which sends a
  // signed-out visitor to the admin login. The storefront still lives at /shop.
  if (process.env.DEVICE_LOCAL === "1") redirect("/dashboard");
  // The Windows app is an Electron shell: if it ever reaches the hosted site root, send it to
  // the admin instead of the storefront.
  const ua = (await headers()).get("user-agent") || "";
  if (/Electron\//.test(ua)) redirect("/dashboard");
  return <StoreHome />;
}
