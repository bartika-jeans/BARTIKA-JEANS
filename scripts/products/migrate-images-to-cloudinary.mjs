#!/usr/bin/env node
// Move product photos from the Supabase Storage bucket to Cloudinary.
//
//   CLOUDINARY_CLOUD_NAME=... CLOUDINARY_API_KEY=... CLOUDINARY_API_SECRET=... \
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//   node scripts/products/migrate-images-to-cloudinary.mjs [--dry-run]
//
// For every product whose image lives in the product-images bucket, the file is downloaded, uploaded
// to Cloudinary under bartika-jeans/products/ with a signed upload, and the product row is pointed at
// the Cloudinary URL. The Storage copy is left in place, so nothing breaks if this is undone.

import { createHash, randomUUID } from "node:crypto";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const CLOUD = process.env.CLOUDINARY_CLOUD_NAME || "";
const API_KEY = process.env.CLOUDINARY_API_KEY || "";
const API_SECRET = process.env.CLOUDINARY_API_SECRET || "";
const SUPA_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPA_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const BUCKET = "product-images";
const FOLDER = "bartika-jeans/products";

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}
if (!dryRun && (!CLOUD || !API_KEY || !API_SECRET)) fail("missing Cloudinary credentials");
if (!SUPA_URL || !SUPA_KEY) fail("missing Supabase url / service role key");

const supaHeaders = { apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` };

async function supa(path, init = {}) {
  const response = await fetch(`${SUPA_URL}${path}`, { ...init, headers: { ...supaHeaders, ...(init.headers || {}) } });
  const text = await response.text();
  if (!response.ok) throw new Error(`${init.method || "GET"} ${path} -> ${response.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

async function uploadToCloudinary(bytes, publicId) {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHash("sha1")
    .update(`folder=${FOLDER}&public_id=${publicId}&timestamp=${timestamp}${API_SECRET}`)
    .digest("hex");
  const form = new FormData();
  form.append("file", new Blob([bytes]), `${publicId}.jpg`);
  form.append("api_key", API_KEY);
  form.append("timestamp", String(timestamp));
  form.append("folder", FOLDER);
  form.append("public_id", publicId);
  form.append("signature", signature);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/image/upload`, { method: "POST", body: form });
  const body = await response.json();
  if (!response.ok || !body.secure_url) throw new Error(`cloudinary upload failed: ${JSON.stringify(body).slice(0, 300)}`);
  return { url: body.secure_url, publicId: body.public_id };
}

const products = await supa(`/rest/v1/products?select=id,sku,name,image_url,image_public_id&order=sku`);
const report = [];
for (const product of products) {
  const source = product.image_url || "";
  if (!source.includes(`/storage/v1/object/public/${BUCKET}/`)) {
    report.push({ sku: product.sku, status: "skipped", reason: source ? "not in the Storage bucket" : "no image" });
    continue;
  }
  const objectPath = decodeURIComponent(source.split(`/storage/v1/object/public/${BUCKET}/`)[1] || "");
  const publicId = `${product.sku}-${randomUUID().slice(0, 8)}`;
  if (dryRun) {
    report.push({ sku: product.sku, status: "dry-run", from: objectPath, to: `${FOLDER}/${publicId}` });
    continue;
  }
  const file = await fetch(source);
  if (!file.ok) throw new Error(`download ${source} -> ${file.status}`);
  const bytes = Buffer.from(await file.arrayBuffer());
  const uploaded = await uploadToCloudinary(bytes, publicId);
  await supa(`/rest/v1/products?id=eq.${product.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image_url: uploaded.url, image_public_id: uploaded.publicId }),
  });
  report.push({ sku: product.sku, status: "moved", url: uploaded.url, public_id: uploaded.publicId });
}

console.log(JSON.stringify(report, null, 2));
console.log(`\n${dryRun ? "dry run: " : ""}${report.filter((r) => r.status === "moved").length} moved, ${report.filter((r) => r.status === "dry-run").length} checked, ${report.filter((r) => r.status === "skipped").length} skipped`);
