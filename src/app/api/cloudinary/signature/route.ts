import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  await requireAdmin();

  // The same signature route signs product images and store videos. The body is optional so the
  // existing image uploader keeps working unchanged; anything that is not explicitly a video is
  // signed exactly as before.
  let kind = "image";
  try {
    const body = (await request.json()) as { kind?: unknown } | null;
    if (body && body.kind === "video") kind = "video";
  } catch {
    kind = "image";
  }

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  const folderMode = process.env.CLOUDINARY_FOLDER_MODE;

  if (
    !cloudName ||
    !apiKey ||
    !apiSecret ||
    (folderMode !== "fixed" && folderMode !== "dynamic")
  ) {
    return NextResponse.json(
      {
        error:
          "إعدادات Cloudinary غير مكتملة. أضف بيانات الحساب وحدد CLOUDINARY_FOLDER_MODE إلى fixed أو dynamic حسب إعداد البيئة.",
      },
      { status: 503 },
    );
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const folder = kind === "video" ? "bartika-jeans/videos" : "bartika-jeans/products";
  const signedParams: Record<string, string> =
    folderMode === "fixed"
      ? { folder, timestamp: String(timestamp) }
      : {
          asset_folder: folder,
          public_id_prefix: `${folder}/`,
          timestamp: String(timestamp),
        };

  const stringToSign =
    Object.keys(signedParams)
      .sort()
      .map((key) => `${key}=${signedParams[key]}`)
      .join("&") + apiSecret;
  const signature = createHash("sha1").update(stringToSign).digest("hex");

  return NextResponse.json({
    cloudName,
    apiKey,
    timestamp,
    folderMode,
    resourceType: kind === "video" ? "video" : "image",
    folder: folderMode === "fixed" ? folder : undefined,
    assetFolder: folderMode === "dynamic" ? folder : undefined,
    publicIdPrefix: folderMode === "dynamic" ? `${folder}/` : undefined,
    signature,
  });
}
