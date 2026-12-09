import { ActionForm } from "@/components/action-form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { setProductActive } from "@/app/actions";
import { EditProductForm } from "./edit-form";
import { GalleryEditor } from "./gallery-editor";
import { ColourCodesEditor } from "./colour-codes";

export default async function EditProduct({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await requireAdmin();
  const [{ data: product, error }, { data: cost }, { data: savedCodes }, { data: gallery }] = await Promise.all([
    supabase
      .from("products")
      .select("id,name,sku,category,sale_price,is_active,image_url,product_variants(id,barcode,size,color,availability,inventory(quantity))")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("product_costs").select("cost_price").eq("product_id", id).maybeSingle(),
    supabase.from("product_colours").select("color,code").eq("product_id", id),
    supabase
      .from("product_images")
      .select("id,url,position,color")
      .eq("product_id", id)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true }),
  ]);
  if (error) throw new Error(error.message);
  if (!product) notFound();

  return (
    <Shell user={user.email || ""} role="admin">
      <Link href="/products" className="text-sm font-bold text-emerald-800 underline">العودة للمنتجات</Link>
      <h2 className="mb-1 mt-2 text-2xl font-black">تعديل: {product.name}</h2>
      {!product.is_active ? (
        <p className="mb-3 rounded-lg bg-amber-100 p-3 text-sm font-bold text-amber-900">
          هذا المنتج مؤرشف: لا يظهر في الكاشير ولا في المتجر.
        </p>
      ) : null}
      <EditProductForm
        product={{
          id: product.id,
          name: product.name,
          sku: product.sku,
          category: product.category,
          price: Number(product.sale_price),
          cost: Number(cost?.cost_price ?? 0),
          variants: product.product_variants.map((v) => ({
            id: v.id,
            barcode: v.barcode,
            size: v.size || "",
            color: v.color || "",
            stock: v.inventory?.quantity ?? 0,
            availability: (v.availability as "available" | "storage" | "out") || "available",
          })),
        }}
      />
      <GalleryEditor
        productId={product.id}
        mainImageUrl={product.image_url}
        images={(gallery || []).map((image) => ({
          id: image.id,
          url: image.url,
          position: Number(image.position),
          color: (image.color as string | null) ?? null,
        }))}
        colors={Array.from(
          new Set((product.product_variants || []).map((v) => (v.color || "").trim()).filter(Boolean)),
        )}
      />
      <ColourCodesEditor
        productId={product.id}
        colours={Array.from(
          new Set((product.product_variants || []).map((v) => (v.color || "").trim()).filter(Boolean)),
        ).map((color) => ({
          color,
          code: ((savedCodes || []).find((row) => (row.color || "").trim().toLowerCase() === color.toLowerCase())?.code as string) || "",
        }))}
      />
      <ActionForm action={setProductActive} className="panel mt-5 p-5">
        <input type="hidden" name="product_id" value={product.id} />
        <input type="hidden" name="active" value={product.is_active ? "false" : "true"} />
        <h3 className="font-black">{product.is_active ? "حذف المنتج (أرشفة)" : "استرجاع المنتج"}</h3>
        <p className="muted my-2 text-sm leading-6">
          {product.is_active
            ? "المنتج يختفي من الكاشير والمتجر. الفواتير والمخزون والتقارير القديمة تفضل سليمة، ويمكنك استرجاعه في أي وقت."
            : "سيعود المنتج للكاشير والمتجر بنفس المخزون."}
        </p>
        <ConfirmButton active={product.is_active} name={product.name} stock={product.product_variants.reduce((t, v) => t + (v.inventory?.quantity ?? 0), 0)} />
      </ActionForm>
    </Shell>
  );
}

import { ConfirmButton } from "./confirm-button";
