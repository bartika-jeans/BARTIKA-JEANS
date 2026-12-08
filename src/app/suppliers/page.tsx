import { redirect } from "next/navigation";

/**
 * Suppliers have no list screen of their own: they are created and listed on /purchases, and the
 * detail page lives at /suppliers/<id>. Anyone who types /suppliers lands there instead of a 404.
 */
export default function SuppliersIndex() {
  redirect("/purchases");
}
