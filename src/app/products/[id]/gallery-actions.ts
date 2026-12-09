"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";

function refresh(productId: string) {
  revalidatePath("/products");
  revalidatePath("/products/" + productId);
  revalidatePath("/shop");
  revalidatePath("/shop");
}

/** Adds one extra photo to the product gallery, after the ones already saved. */
export async function addProductGalleryImage(input: { productId: string; url: string; publicId: string }) {
  const { supabase } = await requireAdmin();
  const url = String(input.url || "").trim();
  if (!/^https:\/\//i.test(url)) throw new Error("رابط الصورة غير صحيح");

  const { data: last } = await supabase
    .from("product_images")
    .select("position")
    .eq("product_id", input.productId)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error } = await supabase.from("product_images").insert({
    product_id: input.productId,
    url,
    public_id: String(input.publicId || ""),
    position: Number(last?.position ?? -1) + 1,
  });
  if (error) throw new Error("تعذر حفظ الصورة: " + error.message);
  refresh(input.productId);
  return { ok: true };
}

/** Binds a gallery photo to one colour, or clears the binding with an empty value. */
export async function setProductGalleryImageColor(input: {
  productId: string;
  imageId: string;
  color: string;
}) {
  const { supabase } = await requireAdmin();
  const color = String(input.color || "").trim();
  const { error } = await supabase
    .from("product_images")
    .update({ color: color || null })
    .eq("id", input.imageId)
    .eq("product_id", input.productId);
  if (error) throw new Error("تعذر حفظ لون الصورة: " + error.message);
  refresh(input.productId);
  return { ok: true };
}

/** Removes one photo from the gallery. The Cloudinary asset itself is kept. */
export async function deleteProductGalleryImage(input: { productId: string; imageId: string }) {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.from("product_images").delete().eq("id", input.imageId);
  if (error) throw new Error("تعذر حذف الصورة: " + error.message);
  refresh(input.productId);
  return { ok: true };
}

/** Moves a photo one place earlier or later in the gallery order. */
export async function moveProductGalleryImage(input: {
  productId: string;
  imageId: string;
  direction: "up" | "down";
}) {
  const { supabase } = await requireAdmin();
  const { data: rows, error } = await supabase
    .from("product_images")
    .select("id,position")
    .eq("product_id", input.productId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw new Error("تعذر تحميل صور المنتج: " + error.message);

  const list = rows || [];
  const index = list.findIndex((row) => row.id === input.imageId);
  if (index < 0) return { ok: false };
  const target = input.direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= list.length) return { ok: false };

  const reordered = [...list];
  const [moved] = reordered.splice(index, 1);
  reordered.splice(target, 0, moved);

  for (let position = 0; position < reordered.length; position += 1) {
    const { error: updateError } = await supabase
      .from("product_images")
      .update({ position })
      .eq("id", reordered[position].id);
    if (updateError) throw new Error("تعذر ترتيب الصور: " + updateError.message);
  }
  refresh(input.productId);
  return { ok: true };
}

/** Makes one gallery photo the product's main image, the one the admin list and storefront show. */
export async function setProductMainImage(input: { productId: string; imageId: string }) {
  const { supabase } = await requireAdmin();
  const { data: image, error } = await supabase
    .from("product_images")
    .select("id,url,public_id")
    .eq("id", input.imageId)
    .eq("product_id", input.productId)
    .maybeSingle();
  if (error) throw new Error("تعذر تحميل الصورة: " + error.message);
  if (!image) throw new Error("الصورة غير موجودة في معرض هذا المنتج");
  const { error: updateError } = await supabase
    .from("products")
    .update({ image_url: image.url, image_public_id: image.public_id || null })
    .eq("id", input.productId);
  if (updateError) throw new Error("تعذر تعيين الصورة الرئيسية: " + updateError.message);
  refresh(input.productId);
  return { ok: true };
}
