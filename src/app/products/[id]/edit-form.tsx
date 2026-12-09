"use client";

import { ActionForm } from "@/components/action-form";
import { useState } from "react";
import { addProductVariants, updateProduct } from "@/app/actions";

type Availability = "available" | "storage" | "out";
type V = { id: string; barcode: string; size: string; color: string; stock: number; availability: Availability };
type P = { id: string; name: string; sku: string; category: string; price: number; cost: number; variants: V[] };
type NewLine = { size: string; color: string; barcode: string; opening_quantity: string; availability: Availability };

const emptyLine = (): NewLine => ({ size: "", color: "", barcode: "", opening_quantity: "", availability: "available" });

export function EditProductForm({ product }: { product: P }) {
  const [variants, setVariants] = useState<V[]>(product.variants);
  const [newLines, setNewLines] = useState<NewLine[]>([emptyLine()]);
  const set = (i: number, patch: Partial<V>) =>
    setVariants((list) => list.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  const setNew = (i: number, patch: Partial<NewLine>) =>
    setNewLines((list) => list.map((line, j) => (j === i ? { ...line, ...patch } : line)));

  const newVariants = newLines
    .map((line) => ({
      size: line.size.trim(),
      color: line.color.trim(),
      barcode: line.barcode.trim(),
      opening_quantity: Number(line.opening_quantity),
      availability: line.availability,
    }))
    .filter((line) => line.size || line.color || line.barcode);

  return (
    <>
      <ActionForm action={updateProduct} className="panel grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">
        <input type="hidden" name="product_id" value={product.id} />
        <input type="hidden" name="variants_json" value={JSON.stringify(variants.map(({ id, barcode, size, color, availability }) => ({ id, barcode, size, color, availability })))} />
        <h3 className="font-black sm:col-span-2 xl:col-span-4">١. بيانات الصنف</h3>
        <label className="text-sm">اسم الصنف<input className="field mt-1" name="name" defaultValue={product.name} required /></label>
        <label className="text-sm">SKU<input className="field mt-1" name="sku" defaultValue={product.sku} required /></label>
        <label className="text-sm">القسم<input className="field mt-1" name="category" defaultValue={product.category} /></label>
        <span />
        <h3 className="mt-2 font-black sm:col-span-2 xl:col-span-4">٢. الأسعار</h3>
        <label className="text-sm">
          سعر التكلفة
          <input
            className="field mt-1"
            name="cost"
            type="number"
            step="0.01"
            min="0.01"
            defaultValue={product.cost > 0 ? product.cost : ""}
            placeholder="مطلوب — مثال 400"
            required
          />
          <span className="muted mt-1 block text-xs">مطلوب: من غيره الأرباح وتقارير الربح تطلع غلط.</span>
        </label>
        <label className="text-sm">سعر البيع<input className="field mt-1" name="price" type="number" step="0.01" min="0.01" defaultValue={product.price} required /></label>
        <div className="sm:col-span-2 xl:col-span-4">
          <h3 className="mb-2 mt-2 font-black">٣. المقاسات والألوان (المخزون الحالي بيتغير من صفحة المخزون بزر «+ كمية»)</h3>
          <div className="space-y-2">
            {variants.map((v, i) => (
              <div key={v.id} className="grid items-end gap-2 sm:grid-cols-5">
                <input className="field" value={v.barcode} onChange={(e) => set(i, { barcode: e.target.value })} placeholder="الباركود" required />
                <input className="field" value={v.size} onChange={(e) => set(i, { size: e.target.value })} placeholder="المقاس" />
                <input className="field" value={v.color} onChange={(e) => set(i, { color: e.target.value })} placeholder="اللون" />
                <label className="text-xs font-bold text-emerald-950">
                  حالة المتجر
                  <select
                    className="field mt-1"
                    value={v.availability}
                    onChange={(e) => set(i, { availability: e.target.value as Availability })}
                  >
                    <option value="available">متاح</option>
                    <option value="storage">في المخزن (بالطلب)</option>
                    <option value="out">نفذ</option>
                  </select>
                </label>
                <div className="self-center rounded-xl bg-emerald-50 px-3 py-2 text-center">
                  <div className="muted text-xs">المخزون الحالي</div>
                  <div className={"text-xl font-black " + (v.stock === 0 ? "text-red-700" : "text-emerald-900")}>{v.stock.toLocaleString("ar-EG")}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <button className="btn btn-primary self-end">حفظ التعديلات</button>
      </ActionForm>

      <ActionForm action={addProductVariants} className="panel mt-5 grid gap-3 p-5">
        <input type="hidden" name="product_id" value={product.id} />
        <input type="hidden" name="variants_json" value={JSON.stringify(newVariants)} />
        <div>
          <h3 className="font-black">٤. إضافة مقاس / لون جديد</h3>
          <p className="muted mt-1 text-xs leading-6">
            يضيف متغيرات جديدة للمنتج بباركود ومخزون منفصلين. المقاسات والألوان الموجودة ومخزونها لا تتأثر إطلاقًا،
            والباركود يُولَّد تلقائيًا لو تركته فارغًا.
          </p>
        </div>
        <div className="space-y-2">
          {newLines.map((line, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-6">
              <input className="field" value={line.size} onChange={(e) => setNew(i, { size: e.target.value })} placeholder="المقاس (مثال 34)" maxLength={40} />
              <input className="field" value={line.color} onChange={(e) => setNew(i, { color: e.target.value })} placeholder="اللون (مثال أزرق)" maxLength={60} />
              <input className="field" value={line.barcode} onChange={(e) => setNew(i, { barcode: e.target.value })} placeholder="الباركود (اختياري)" maxLength={64} />
              <input className="field" value={line.opening_quantity} onChange={(e) => setNew(i, { opening_quantity: e.target.value })} placeholder="كام قطعة؟ (٠ لو مفيش)" type="number" min="0" step="1" />
              <select
                className="field"
                value={line.availability}
                onChange={(e) => setNew(i, { availability: e.target.value as Availability })}
              >
                <option value="available">متاح</option>
                <option value="storage">في المخزن (بالطلب)</option>
                <option value="out">نفذ (يظهر للعميل ويقدر يطلبه)</option>
              </select>
              <button
                type="button"
                className="btn self-center"
                onClick={() => setNewLines((list) => (list.length > 1 ? list.filter((_, j) => j !== i) : [emptyLine()]))}
              >
                حذف السطر
              </button>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-gold" onClick={() => setNewLines((list) => [...list, emptyLine()])} disabled={newLines.length >= 50}>
            ＋ سطر آخر
          </button>
          <button className="btn btn-primary" disabled={!newVariants.length}>
            إضافة المقاسات والألوان
          </button>
          {!newVariants.length ? <span className="muted text-xs">املأ مقاسًا أو لونًا أولًا.</span> : null}
        </div>
      </ActionForm>
    </>
  );
}
