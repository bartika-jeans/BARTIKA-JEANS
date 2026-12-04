import { StoreHome } from "@/components/store-home";

export const revalidate = 60;

export default async function StoreAlias() {
  return <StoreHome />;
}
