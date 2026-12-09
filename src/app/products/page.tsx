import { ActionForm } from "@/components/action-form";
import { money } from "@/lib/money";
import { requireAdmin } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { PageHeader } from "@/components/page-header";
import { addProduct } from "@/app/actions";
import { CloudinaryProductImage } from "@/components/cloudinary-product-image";
import Link from "next/link";
import { ProductVariantsEditor } from "./product-variants-editor";
import { sizedImage } from "@/lib/cloudinary-image";

export default async function Products() {
  const { supabase, user } = await requireAdmin();

  const { data, error } = await supabase
    .from("products")
    .select(
      "id,name,sku,category,sale_price,image_url,is_active,product_variants(id,barcode,size,color,inventory(quantity))",
    )
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);

  return (
    <Shell user={user.email || ""} role="admin">
      <PageHeader title="إدارة المنتجات" subtitle="إضافة وتعديل وأرشفة الأصناف" />
      <details className="mb-6">
      <summary className="btn btn-gold mb-3 inline-block cursor-pointer text-sm">＋ إضافة صنف جديد</summary>
      <ActionForm
        action={addProduct}
        className="panel grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4"
      >
        <h3 className="font-black sm:col-span-2 xl:col-span-4">١. بيانات الصنف</h3>
        <input className="field" name="name" placeholder="اسم الصنف" required />
        <input className="field" name="name_en" placeholder="الاسم بالإنجليزية (اختياري)" />
        <input className="field" name="sku" placeholder="كود SKU" required />
        <input className="field" name="category" placeholder="القسم" />
        <h3 className="mt-2 font-black sm:col-span-2 xl:col-span-4">٢. الأسعار</h3>
        <label className="text-sm">
          سعر التكلفة / الشراء
          <input
            className="field mt-1"
            name="cost"
            type="number"
            step="0.01"
            min="0.01"
            placeholder="جنيه مصري"
            required
          />
        </label>
        <label className="text-sm">
          سعر البيع
          <input
            className="field mt-1"
            name="price"
            type="number"
            step="0.01"
            min="0.01"
            placeholder="جنيه مصري"
            required
          />
        </label>
        <h3 className="mt-2 font-black sm:col-span-2 xl:col-span-4">٣. المقاسات والألوان والكمية</h3>
        <ProductVariantsEditor />
        <h3 className="mt-2 font-black sm:col-span-2 xl:col-span-4">٤. الصورة</h3>
        <CloudinaryProductImage />
        <button className="btn btn-primary self-end">حفظ الصنف</button>
      </ActionForm>
      </details>

      <div className="panel table-wrap p-4">
        <table>
          <thead>
            <tr>
              <th>الصورة</th>
              <th>الصنف</th>
              <th>SKU</th>
              <th>سعر البيع</th>
              <th>المتغيرات</th>
              <th>إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {(data || []).map((product) => (
              <tr key={product.id}>
                <td>
                  {product.image_url ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={sizedImage(product.image_url, 112)} alt={product.name} className="h-14 w-14 rounded-lg object-cover" />
                    </>
                  ) : "—"}
                </td>
                <td>{product.name}{product.is_active ? "" : " (مؤرشف)"}</td>
                <td>{product.sku}</td>
                <td>{money(Number(product.sale_price))}</td>
                <td>
                  {product.product_variants.map((variant) => (
                    <div key={variant.id} className="text-sm">
                      {variant.barcode} · {variant.size || "—"} · {variant.color || "—"} ·
                      مخزون:{" "}
                      {(variant.inventory?.quantity ?? 0).toLocaleString("ar-EG")}
                    </div>
                  ))}
                </td>
                <td>
                  <Link className="btn btn-gold text-sm" href={"/products/" + product.id}>تعديل / حذف</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
