/**
 * Cloudinary delivery helper.
 *
 * Uploads are stored at full camera size (often 2-4 MB), and next/image runs with
 * `unoptimized: true` in this project, so every shop page used to download the original
 * file. Asking Cloudinary for a right-sized, auto-format copy keeps the same URL shape,
 * needs no build step, and leaves existing image URLs working unchanged.
 */

const UPLOAD = "/image/upload/";
const CLOUDINARY_URL = /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//;

function firstSegment(url: string): string {
  const at = url.indexOf(UPLOAD);
  if (at < 0) return "";
  return url.slice(at + UPLOAD.length).split("/")[0] ?? "";
}

/** True when the URL already carries a transform or a version segment, so we leave it alone. */
function alreadyTransformed(url: string): boolean {
  const segment = firstSegment(url);
  if (!segment) return false;
  if (/^v\d+$/.test(segment)) return false;
  return /^[a-z]{1,3}_[^/]*$/i.test(segment);
}

/**
 * Return a delivery URL for `width` CSS pixels: `f_auto` (WebP/AVIF where supported),
 * `q_auto` (Cloudinary's perceptual quality) and `c_limit` (never upscale).
 * Anything that is not a Cloudinary upload URL is returned untouched.
 */
export function sizedImage(url: string | null | undefined, width: number): string {
  if (!url) return "";
  if (!CLOUDINARY_URL.test(url) || alreadyTransformed(url)) return url;
  const w = Math.max(1, Math.round(width));
  return url.replace(UPLOAD, `${UPLOAD}f_auto,q_auto,c_limit,w_${w}/`);
}
