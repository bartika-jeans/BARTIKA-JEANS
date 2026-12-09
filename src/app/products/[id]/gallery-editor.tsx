"use client";

import { useState, useTransition, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ArrowLeft, Star, Trash2 } from "lucide-react";
import {
  addProductGalleryImage,
  deleteProductGalleryImage,
  moveProductGalleryImage,
  setProductGalleryImageColor,
  setProductMainImage,
} from "./gallery-actions";

type GalleryImage = { id: string; url: string; position: number; color: string | null };

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = ["image/jpeg", "image/png", "image/webp"];

async function uploadOne(file: File) {
  const signatureResponse = await fetch("/api/cloudinary/signature", { method: "POST" });
  if (signatureResponse.ok) {
    const signature = (await signatureResponse.json()) as {
      cloudName?: string;
      apiKey?: string;
      timestamp?: number;
      folderMode?: "fixed" | "dynamic";
      folder?: string;
      assetFolder?: string;
      publicIdPrefix?: string;
      signature?: string;
      error?: string;
    };
    if (!signature.cloudName || !signature.apiKey || !signature.timestamp || !signature.signature) {
      throw new Error(signature.error || "تعذر تجهيز رفع الصورة.");
    }
    const payload = new FormData();
    payload.append("file", file);
    payload.append("api_key", signature.apiKey);
    payload.append("timestamp", String(signature.timestamp));
    payload.append("signature", signature.signature);
    if (signature.folderMode === "fixed" && signature.folder) {
      payload.append("folder", signature.folder);
    } else if (signature.folderMode === "dynamic" && signature.assetFolder && signature.publicIdPrefix) {
      payload.append("asset_folder", signature.assetFolder);
      payload.append("public_id_prefix", signature.publicIdPrefix);
    } else {
      throw new Error("إعداد مسار مجلدات Cloudinary غير مكتمل.");
    }
    const response = await fetch(`https://api.cloudinary.com/v1_1/${signature.cloudName}/image/upload`, {
      method: "POST",
      body: payload,
    });
    const uploaded = (await response.json()) as {
      secure_url?: string;
      public_id?: string;
      error?: { message?: string };
    };
    if (!response.ok || !uploaded.secure_url || !uploaded.public_id) {
      throw new Error(uploaded.error?.message || "فشل رفع الصورة.");
    }
    return { url: uploaded.secure_url, publicId: uploaded.public_id };
  }

  const payload = new FormData();
  payload.append("file", file);
  const response = await fetch("/api/products/image", { method: "POST", body: payload });
  const uploaded = (await response.json()) as {
    image_url?: string;
    image_public_id?: string;
    error?: string;
  };
  if (!response.ok || !uploaded.image_url || !uploaded.image_public_id) {
    throw new Error(uploaded.error || "فشل رفع الصورة.");
  }
  return { url: uploaded.image_url, publicId: uploaded.image_public_id };
}

export function GalleryEditor({
  productId,
  images,
  mainImageUrl,
  colors = [],
}: {
  productId: string;
  images: GalleryImage[];
  mainImageUrl?: string | null;
  colors?: string[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  async function onFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files || []);
    if (!files.length) return;
    setMessage("");
    setBusy(true);
    try {
      let saved = 0;
      for (const file of files) {
        if (!ALLOWED.includes(file.type)) {
          throw new Error(`${file.name}: الصيغة غير مدعومة، استخدم JPG أو PNG أو WebP.`);
        }
        if (file.size > MAX_BYTES) {
          throw new Error(`${file.name}: أكبر من 10 ميجابايت.`);
        }
        const uploaded = await uploadOne(file);
        await addProductGalleryImage({ productId, url: uploaded.url, publicId: uploaded.publicId });
        saved += 1;
      }
      setMessage(`تم رفع ${saved} صورة وإضافتها للمعرض.`);
      startTransition(() => router.refresh());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "حدث خطأ أثناء رفع الصور.");
    } finally {
      setBusy(false);
      event.currentTarget.value = "";
    }
  }

  function remove(imageId: string) {
    setMessage("");
    startTransition(async () => {
      try {
        await deleteProductGalleryImage({ productId, imageId });
        router.refresh();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "تعذر حذف الصورة.");
      }
    });
  }

  function move(imageId: string, direction: "up" | "down") {
    setMessage("");
    startTransition(async () => {
      try {
        await moveProductGalleryImage({ productId, imageId, direction });
        router.refresh();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "تعذر ترتيب الصور.");
      }
    });
  }

  function setColor(imageId: string, color: string) {
    setMessage("");
    startTransition(async () => {
      try {
        await setProductGalleryImageColor({ productId, imageId, color });
        setMessage(color ? `تم ربط الصورة باللون ${color}.` : "تم فصل الصورة عن الألوان.");
        router.refresh();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "تعذر حفظ لون الصورة.");
      }
    });
  }

  function setMain(imageId: string) {
    setMessage("");
    startTransition(async () => {
      try {
        await setProductMainImage({ productId, imageId });
        setMessage("تم تعيين الصورة الرئيسية.");
        router.refresh();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "تعذر تعيين الصورة الرئيسية.");
      }
    });
  }

  return (
    <section className="panel mt-5 p-5">
      <h3 className="font-black">معرض صور المنتج</h3>
      <p className="muted my-2 text-sm leading-6">
        اضغط «رئيسية» على أي صورة لتصبح هي الصورة المعروضة في قائمة المنتجات وفي المتجر. الصور الإضافية تظهر بعد الصورة الرئيسية، والحد الأقصى للصورة 10 ميجابايت.
      </p>
      <label className="mt-3 block text-sm font-bold">
        إضافة صور
        <input
          className="field mt-2"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          onChange={onFiles}
          disabled={busy || pending}
        />
      </label>
      <p className="muted mt-2 text-xs" aria-live="polite">
        {busy ? "جاري رفع الصور..." : message || `${images.length} صورة في المعرض`}
      </p>

      {images.length ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {images.map((image, index) => (
            <div key={image.id} className="rounded-xl border border-slate-200 p-2">
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image.url} alt={"صورة المنتج " + (index + 1)} className="h-40 w-full rounded-lg object-cover" />
                {image.url === mainImageUrl ? (
                  <span className="absolute start-2 top-2 rounded-full bg-emerald-700 px-2 py-1 text-[11px] font-bold text-white">
                    الصورة الرئيسية
                  </span>
                ) : null}
              </div>
              <label className="mt-2 block text-xs font-bold text-emerald-950">
                اللون المرتبط بالصورة
                <select
                  className="field mt-1 text-xs"
                  value={image.color || ""}
                  disabled={pending}
                  onChange={(event) => setColor(image.id, event.currentTarget.value)}
                >
                  <option value="">بدون لون (تظهر مع كل الألوان)</option>
                  {Array.from(new Set([...colors, ...(image.color ? [image.color] : [])])).map((color) => (
                    <option key={color} value={color}>
                      {color}
                    </option>
                  ))}
                </select>
              </label>
              <div className="mt-2 flex items-center justify-between gap-1">
                <span className="muted text-xs">#{index + 1}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setMain(image.id)}
                    disabled={pending || image.url === mainImageUrl}
                    aria-label="تعيين كصورة رئيسية"
                    title="تعيين كصورة رئيسية"
                    className="rounded-lg border border-emerald-200 p-1.5 text-emerald-800 disabled:opacity-40"
                  >
                    <Star size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(image.id, "up")}
                    disabled={index === 0 || pending}
                    aria-label="تحريك لليمين"
                    className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40"
                  >
                    <ArrowRight size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(image.id, "down")}
                    disabled={index === images.length - 1 || pending}
                    aria-label="تحريك لليسار"
                    className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40"
                  >
                    <ArrowLeft size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(image.id)}
                    disabled={pending}
                    aria-label="حذف الصورة"
                    className="rounded-lg border border-red-200 p-1.5 text-red-700 disabled:opacity-40"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted mt-3 text-sm">لا توجد صور إضافية بعد.</p>
      )}
    </section>
  );
}
