import { redirect } from "next/navigation";
import { StoreHome } from "@/components/store-home";

export const revalidate = 60;

export default async function Home() {
  // The device build is a management system: it opens on the dashboard, which sends a
  // signed-out visitor to the admin login. The storefront still lives at /shop.
  if (process.env.DEVICE_LOCAL === "1") redirect("/dashboard");
  return <StoreHome />;
}
