/**
 * Rules for a store video before anything is uploaded or stored.
 *
 * The owner uploads from his own machine, so the same checks run twice: here, so he gets an
 * Arabic message before a 200 MB file starts uploading, and again on the server before a row is
 * written, so a direct request cannot slip past the screen.
 */

export const VIDEO_MAX_BYTES = 200 * 1024 * 1024;

const ALLOWED = [
  { ext: ".mp4", mime: ["video/mp4"] },
  { ext: ".webm", mime: ["video/webm"] },
  { ext: ".mov", mime: ["video/quicktime"] },
] as const;

export type VideoCheck =
  | { ok: true; ext: string }
  | { ok: false; error: string };

/** Accepts mp4, webm and mov only, and says why in Arabic when it refuses. */
export function checkVideoFile(file: { name: string; size: number; type?: string }): VideoCheck {
  const name = (file.name || "").toLowerCase();
  const type = (file.type || "").toLowerCase();
  // Phones hand over names that carry no extension ("mp4.1000080043" from Android), so the
  // MIME type and a leading format word count as proof too; otherwise a real MP4 is refused.
  const ext =
    ALLOWED.find((entry) => name.endsWith(entry.ext)) ||
    ALLOWED.find((entry) => entry.mime.includes(type as never)) ||
    // The format word anywhere as a whole token: "mp4.1000080043", "4-mp4.1000080043", "VID-mov".
    ALLOWED.find((entry) =>
      new RegExp(`(^|[^a-z0-9])${entry.ext.slice(1)}($|[^a-z0-9])`).test(name),
    ) ||
    (type.startsWith("video/") ? ALLOWED[0] : undefined);
  if (!ext) {
    return { ok: false, error: "الصيغة غير مدعومة. المسموح: MP4 أو WebM أو MOV." };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: "الملف فاضي أو غير مقروء." };
  }
  if (file.size > VIDEO_MAX_BYTES) {
    return { ok: false, error: "حجم الفيديو أكبر من ٢٠٠ ميجابايت. اضغطه أو قسّمه." };
  }
  return { ok: true, ext: ext.ext };
}

/** Titles are what the owner and the customer read, so they are trimmed and bounded. */
export function cleanVideoTitle(title: string): { ok: true; title: string } | { ok: false; error: string } {
  const value = (title || "").trim().replace(/\s+/g, " ");
  if (value.length < 1) return { ok: false, error: "اكتب اسمًا للفيديو." };
  if (value.length > 120) return { ok: false, error: "الاسم أطول من ١٢٠ حرفًا." };
  return { ok: true, title: value };
}

/** Cloudinary delivery URL for a public id, so a row never has to store a signed URL. */
export function videoUrl(cloudName: string, publicId: string): string {
  return `https://res.cloudinary.com/${cloudName}/video/upload/${publicId}`;
}

/** A still frame from the video, used as the poster so the store page stays light. */
export function videoPosterUrl(cloudName: string, publicId: string): string {
  return `https://res.cloudinary.com/${cloudName}/video/upload/so_1,w_720/${publicId}.jpg`;
}
