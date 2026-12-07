import { StoreHome } from "@/components/store-home";

export const revalidate = 60;

export default async function ShopHome() {
  return <StoreHome />;
}
