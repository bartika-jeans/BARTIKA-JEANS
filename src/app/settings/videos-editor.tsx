"use client";

import { useRef, useState } from "react";
import { addStoreVideo } from "@/app/actions";
import { initialActionState } from "@/lib/action-result";
import { checkVideoFile, cleanVideoTitle, videoPosterUrl, videoUrl } from "@/lib/store-videos";

type Signature = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  folderMode: "fixed" | "dynamic";
  folder?: string;
  assetFolder?: string;
  publicIdPrefix?: string;
  signature: string;
};

/**
 * Upload a video straight to Cloudinary with a signature the server signs, then save the row.
 *
 * The file never passes through our server, so a 200 MB video does not hit a serverless body
 * limit; the server only ever sees the public id and the delivery URLs. Every failure has an
 * Arabic message, and progress is shown because a silent upload looks broken.
 */
export default function VideosEditor({ products }: { products: { id: string; name: string }[] }) {
  const [title, setTitle] = useState("");
  const [productId, setProductId] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState("");
  const [ok, setOk] = useState(false);
  // The file waits here until the owner presses upload: a mis-picked 200 MB video must not start
  // uploading on its own the moment the picker closes.
  const [pending, setPending] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    setMessage("");
    setOk(false);

    const check = checkVideoFile(file);
    if (!check.ok) return setMessage(check.error);
    const cleanTitle = cleanVideoTitle(title);
    if (!cleanTitle.ok) return setMessage(cleanTitle.error);

    setBusy(true);
    setProgress(0);
    try {
      // Every step reports its own reason: a generic "unexpected error" hides a refused signature,
      // a refused file and a failed save behind the same words.
      const sigRes = await fetch("/api/cloudinary/signature", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "video" }),
      });
      const sigText = await sigRes.text();
      let sig: (Signature & { error?: string }) | null = null;
      try {
        sig = JSON.parse(sigText) as Signature & { error?: string };
      } catch {
        sig = null;
      }
      if (!sigRes.ok || !sig || sig.error) {
        setMessage(
          sig?.error ||
            `تعذر تجهيز الرفع (${sigRes.status}). ${sigText.slice(0, 160) || "رد غير مفهوم من السيرفر."}`,
        );
        return;
      }

      const form = new FormData();
      form.append("file", file);
      form.append("api_key", sig.apiKey);
      form.append("timestamp", String(sig.timestamp));
      form.append("signature", sig.signature);
      if (sig.folderMode === "fixed" && sig.folder) form.append("folder", sig.folder);
      if (sig.folderMode === "dynamic" && sig.assetFolder) form.append("asset_folder", sig.assetFolder);
      if (sig.folderMode === "dynamic" && sig.publicIdPrefix) form.append("public_id_prefix", sig.publicIdPrefix);

      const uploaded = await new Promise<{ public_id: string } | { error: string }>((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", `https://api.cloudinary.com/v1_1/${sig.cloudName}/video/upload`);
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) setProgress(Math.round((event.loaded / event.total) * 100));
        };
        xhr.onload = () => {
          try {
            const body = JSON.parse(xhr.responseText);
            if (xhr.status >= 200 && xhr.status < 300 && body.public_id) resolve({ public_id: body.public_id });
            else
              resolve({
                error: `فشل رفع الفيديو (${xhr.status}): ${body?.error?.message || "رد غير مفهوم من Cloudinary"}`,
              });
          } catch {
            resolve({ error: `فشل رفع الفيديو (${xhr.status}): رد غير مفهوم من Cloudinary` });
          }
        };
        xhr.onerror = () => resolve({ error: "انقطع الاتصال أثناء الرفع. جرّب شبكة أفضل." });
        xhr.ontimeout = () => resolve({ error: "انتهت مهلة الرفع قبل اكتماله. جرّب ملفًا أصغر." });
        xhr.send(form);
      });

      if ("error" in uploaded) {
        setMessage(uploaded.error);
        return;
      }

      const fd = new FormData();
      fd.set("title", cleanTitle.title);
      fd.set("public_id", uploaded.public_id);
      fd.set("video_url", videoUrl(sig.cloudName, uploaded.public_id));
      fd.set("poster_url", videoPosterUrl(sig.cloudName, uploaded.public_id));
      if (productId) fd.set("product_id", productId);
      let saved;
      try {
        saved = await addStoreVideo(initialActionState, fd);
      } catch (error) {
        setMessage(
          "تم رفع الفيديو لكن حفظه فشل: " +
            (error instanceof Error ? error.message : "خطأ غير معروف") +
            " — الفيديو موجود على Cloudinary، أعد المحاولة بعد تحديث الصفحة.",
        );
        return;
      }
      if (!saved.ok) {
        setMessage(saved.message || "تم الرفع لكن لم يتم حفظه في المتجر.");
        return;
      }
      setOk(true);
      setMessage("تم رفع الفيديو وحفظه في المتجر.");
      setTitle("");
      setProgress(100);
      if (fileRef.current) fileRef.current.value = "";
      setPending(null);
    } catch (error) {
      setMessage(
        "حصل خطأ أثناء الرفع: " + (error instanceof Error ? error.message : "خطأ غير معروف") + ". جرّب تاني.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel p-5">
      <h3 className="font-black">فيديوهات المتجر</h3>
      <p className="muted mt-1 text-sm">
        ارفع فيديو من جهازك ويظهر في الصفحة الرئيسية للمتجر، أو اختر منتجًا ليظهر في صفحته. المسموح MP4 أو WebM
        أو MOV، وحتى ٢٠٠ ميجابايت.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-bold">
          اسم الفيديو
          <input
            className="field mt-2"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={120}
            placeholder="مثال: تشكيلة الصيف"
          />
        </label>
        <label className="block text-sm font-bold">
          يظهر في
          <select className="field mt-2" value={productId} onChange={(event) => setProductId(event.target.value)}>
            <option value="">الصفحة الرئيسية للمتجر</option>
            {products.map((product) => (
              <option key={product.id} value={product.id}>
                صفحة المنتج: {product.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="mt-3 block text-sm font-bold">
        ملف الفيديو
        <input
          ref={fileRef}
          className="field mt-2"
          type="file"
          accept="video/mp4,video/webm,video/quicktime"
          disabled={busy}
          onChange={(event) => {
            setPending(event.target.files?.[0] ?? null);
            setMessage("");
          }}
        />
      </label>

      <button
        type="button"
        className="btn btn-primary mt-4 w-full text-sm sm:w-auto"
        disabled={busy || !pending}
        onClick={() => {
          if (pending) void upload(pending);
        }}
      >
        {busy ? `جارٍ الرفع… ${progress}%` : "رفع الفيديو وحفظه"}
      </button>

      {busy ? (
        <div className="mt-3">
          <div className="h-2 w-full overflow-hidden rounded-full bg-emerald-100">
            <div className="h-full bg-emerald-700 transition-all" style={{ width: `${progress}%` }} />
          </div>
          <p className="muted mt-1 text-xs">جارٍ الرفع… {progress}%</p>
        </div>
      ) : null}

      {message ? (
        <p
          role="alert"
          className={
            "mt-3 rounded-xl px-3 py-2 text-xs font-bold " +
            (ok ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-800")
          }
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}
