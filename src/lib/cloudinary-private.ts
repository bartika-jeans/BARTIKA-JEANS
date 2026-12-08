import { createHash } from "node:crypto";
import { cloudinaryEnv } from "@/lib/cloudinary-backup";

export const REPORTS_FOLDER = "bartika-jeans/daily-reports";
export const PROOFS_FOLDER = "bartika-jeans/deposit-proofs";
export const MAX_PRIVATE_BYTES = 9.5 * 1024 * 1024; // Cloudinary free plan raw limit is 10 MB

type Env = NonNullable<ReturnType<typeof cloudinaryEnv>>;

function sign(params: Record<string, string>, secret: string) {
  const text =
    Object.keys(params)
      .sort()
      .map((k) => `${k}=${params[k]}`)
      .join("&") + secret;
  return createHash("sha1").update(text).digest("hex");
}

/**
 * Upload one file as raw + type "authenticated" (no public URL) and prove the plain URL is refused.
 * Same-named uploads overwrite. If privacy cannot be proven the file is deleted and an error is thrown.
 */
/**
 * Signature for a browser-direct upload of one private (authenticated) raw asset.
 * The public id is fixed by the caller, so a signature can never write anywhere else.
 */
export function signPrivateUpload(
  env: Env,
  opts: { publicId: string; timestamp: string; folderMode: string; folder?: string },
): { signature: string; params: Record<string, string> } {
  const params: Record<string, string> = {
    overwrite: "true",
    public_id: opts.publicId,
    timestamp: opts.timestamp,
    type: "authenticated",
  };
  if (opts.folderMode === "dynamic" && opts.folder) params.asset_folder = opts.folder;
  return { signature: sign(params, env.apiSecret), params };
}

export async function uploadPrivateFile(
  env: Env,
  opts: { name: string; bytes: Buffer; mime: string; folder?: string },
): Promise<{ publicId: string; bytes: number }> {
  if (opts.bytes.length > MAX_PRIVATE_BYTES) {
    throw new Error(`الملف ${opts.name} بحجم ${(opts.bytes.length / 1048576).toFixed(1)}MB أكبر من حد Cloudinary المجاني (10MB)`);
  }
  const folder = opts.folder || REPORTS_FOLDER;
  const publicId = `${folder}/${opts.name}`;
  const params: Record<string, string> = {
    overwrite: "true",
    public_id: publicId,
    timestamp: String(Math.floor(Date.now() / 1000)),
    type: "authenticated",
  };
  if (env.folderMode === "dynamic") params.asset_folder = folder;
  const form = new FormData();
  for (const [k, v] of Object.entries(params)) form.append(k, v);
  form.append("api_key", env.apiKey);
  form.append("signature", sign(params, env.apiSecret));
  form.append("file", new Blob([new Uint8Array(opts.bytes)], { type: opts.mime }), opts.name);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${env.cloudName}/raw/upload`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(15000),
  });
  const out = (await res.json()) as { public_id?: string; secure_url?: string; type?: string; error?: { message?: string } };
  if (!res.ok || !out.public_id || !out.secure_url) {
    throw new Error("فشل رفع الملف إلى Cloudinary: " + (out.error?.message || res.status));
  }
  // Cloudinary answers the URL it hands back in secure_url: for an authenticated asset that URL
  // already carries a delivery signature (s--sig--/v...), so it returns 200 and proves nothing
  // about privacy. The URL that must be refused is the unsigned one built from the stored public
  // id. Only a definitive denial counts as proof; anything else (429, 5xx, a redirect, no answer)
  // is unproven, and an unproven file is deleted rather than trusted.
  const unsignedUrl =
    `https://res.cloudinary.com/${env.cloudName}/raw/authenticated/` +
    out.public_id.split("/").map(encodeURIComponent).join("/");
  const probe = async (): Promise<number | null> => {
    try {
      const res = await fetch(unsignedUrl, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(8000) });
      const status = res.status;
      await res.body?.cancel();
      return status;
    } catch {
      return null;
    }
  };
  const DENIED = new Set([401, 403, 404]);
  let status = await probe();
  if (status !== null && !DENIED.has(status)) status = await probe(); // one retry before calling it unproven
  const provenPrivate = out.type === "authenticated" && status !== null && DENIED.has(status);
  if (!provenPrivate) {
    const q = "public_ids[]=" + encodeURIComponent(out.public_id);
    await fetch(`https://api.cloudinary.com/v1_1/${env.cloudName}/resources/raw/authenticated?${q}`, {
      method: "DELETE",
      headers: { Authorization: "Basic " + Buffer.from(`${env.apiKey}:${env.apiSecret}`).toString("base64") },
    }).catch(() => undefined);
    if (status !== null && status < 400) {
      throw new Error("الملف اتحفظ مكشوف على Cloudinary، اتمسح وما اتحفظش.");
    }
    throw new Error(
      `تعذر إثبات أن الملف خاص على Cloudinary (الرد ${status === null ? "بلا رد" : status})، اتمسح وما اتحفظش.`,
    );
  }
  return { publicId: out.public_id, bytes: opts.bytes.length };
}

/**
 * Time-limited delivery URL for an authenticated (private) asset. Cloudinary signs
 * `public_id` + `timestamp` with the API secret, so the link stops working after `expiresIn`.
 */
export function signedPrivateUrl(env: Env, publicId: string, expiresIn = 3600): string {
  const timestamp = Math.floor(Date.now() / 1000) + Math.max(60, Math.floor(expiresIn));
  const signature = sign({ public_id: publicId, timestamp: String(timestamp) }, env.apiSecret);
  const path = publicId.split("/").map(encodeURIComponent).join("/");
  return `https://res.cloudinary.com/${env.cloudName}/raw/authenticated/${path}?timestamp=${timestamp}&signature=${signature}&api_key=${env.apiKey}`;
}

/**
 * Signed download URL for an authenticated (private) raw asset. This is the endpoint that
 * actually serves private bytes; the plain delivery URL answers 401. Short-lived by design.
 */
export function privateDownloadUrl(env: Env, publicId: string, expiresIn = 900): string {
  const timestamp = String(Math.floor(Date.now() / 1000) + Math.max(60, Math.floor(expiresIn)));
  const signature = sign({ public_id: publicId, timestamp, type: "authenticated" }, env.apiSecret);
  const query = new URLSearchParams({
    public_id: publicId,
    type: "authenticated",
    timestamp,
    api_key: env.apiKey,
    signature,
  });
  return `https://api.cloudinary.com/v1_1/${env.cloudName}/raw/download?${query.toString()}`;
}

/** Day workbook + running workbook (falls back to the current year if the all-time file is too large). */
export async function uploadDailyReports(
  env: Env,
  files: { name: string; bytes: Buffer; mime: string }[],
): Promise<{ uploaded: { publicId: string; bytes: number }[]; failed: string[] }> {
  const uploaded: { publicId: string; bytes: number }[] = [];
  const failed: string[] = [];
  for (const f of files) {
    try {
      uploaded.push(await uploadPrivateFile(env, f));
    } catch (e) {
      failed.push(f.name + ": " + (e instanceof Error ? e.message : String(e)));
    }
  }
  return { uploaded, failed };
}
