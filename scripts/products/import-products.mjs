#!/usr/bin/env node
// Bulk product intake for BARTIKA JEANS.
//
//   node scripts/products/import-products.mjs manifest.json [--dry-run]
//
// Env: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or pass --url / --key).
// The manifest is a JSON array of products:
//   [{
//     "name": "بنطلون جينز سليم", "name_en": "Slim Fit Jeans", "category": "جينز",
//     "sale_price": 750, "cost_price": 420, "description": "...",
//     "images": ["/downloads/p1.jpg"],
//     "variants": [{ "color": "أسود", "size": "30", "quantity": 2, "barcode": "200000000001" }]
//   }]
// Barcodes and SKUs are generated when the manifest leaves them out, so the minimum per product is
// name, sale price, cost price, colors/sizes, quantities and at least one photo.

import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { createHash, randomUUID } from "node:crypto";

const BUCKET = "product-images";
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const manifestPath = args.find((a) => !a.startsWith("--"));
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const url = (flag("--url") || process.env.SUPABASE_URL || "").replace(/\/$/, "");
const key = flag("--key") || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
if (!manifestPath) fail("usage: node scripts/products/import-products.mjs manifest.json [--dry-run]");
if (!dryRun && (!url || !key)) fail("missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

const headers = { apikey: key, Authorization: `Bearer ${key}` };

async function api(path, init = {}) {
  const response = await fetch(`${url}${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers || {}) },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${init.method || "GET"} ${path} -> ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const MIME = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
let barcodeCounter = 0;
const stamp = Date.now().toString(36).toUpperCase();

function slug(value) {
  return String(value).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 24) || "product";
}

// Cloudinary is the primary store; Supabase Storage is the fallback when no Cloudinary settings are
// present, so the same command works in both setups.
async function uploadImage(filePath, sku) {
  const mime = MIME[extname(filePath).toLowerCase()];
  if (!mime) throw new Error(`unsupported image type: ${filePath}`);
  const objectPath = `products/${sku}-${randomUUID().slice(0, 8)}${extname(filePath).toLowerCase()}`;
  if (dryRun) return { objectPath, publicUrl: `(dry-run) ${objectPath}` };
  const bytes = readFileSync(filePath);
  if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
    const publicId = `${sku}-${randomUUID().slice(0, 8)}`;
    const folder = "bartika-jeans/products";
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHash("sha1")
      .update(`folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${process.env.CLOUDINARY_API_SECRET}`)
      .digest("hex");
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: mime }), `${publicId}${extname(filePath).toLowerCase()}`);
    form.append("api_key", process.env.CLOUDINARY_API_KEY);
    form.append("timestamp", String(timestamp));
    form.append("folder", folder);
    form.append("public_id", publicId);
    form.append("signature", signature);
    const response = await fetch(`https://api.cloudinary.com/v1_1/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload`, { method: "POST", body: form });
    const body = await response.json();
    if (!response.ok || !body.secure_url) throw new Error(`cloudinary upload failed: ${JSON.stringify(body).slice(0, 200)}`);
    return { objectPath: body.public_id, publicUrl: body.secure_url };
  }
  const response = await fetch(`${url}/storage/v1/object/${BUCKET}/${objectPath}`, {
    method: "POST",
    headers: { ...headers, "Content-Type": mime, "x-upsert": "false" },
    body: bytes,
  });
  if (!response.ok) throw new Error(`upload ${filePath} -> ${response.status} ${(await response.text()).slice(0, 200)}`);
  return { objectPath, publicUrl: `${url}/storage/v1/object/public/${BUCKET}/${objectPath}` };
}

const products = JSON.parse(readFileSync(manifestPath, "utf8"));
if (!Array.isArray(products)) fail("manifest must be a JSON array");

const report = [];
for (const [index, product] of products.entries()) {
  const problems = [];
  if (!product.name) problems.push("name");
  if (!(Number(product.sale_price) > 0)) problems.push("sale_price");
  if (!(Number(product.cost_price) >= 0)) problems.push("cost_price");
  if (!Array.isArray(product.variants) || product.variants.length === 0) problems.push("variants");
  if (!Array.isArray(product.images) || product.images.length === 0) problems.push("images");
  if (problems.length) {
    report.push({ product: product.name || `#${index}`, status: "skipped", reason: `missing ${problems.join(", ")}` });
    continue;
  }

  const sku = product.sku || `BJ-${stamp}-${String(index + 1).padStart(3, "0")}`;
  const images = [];
  for (const image of product.images) images.push(await uploadImage(image, slug(sku)));

  if (dryRun) {
    report.push({
      product: product.name,
      status: "dry-run",
      sku,
      image: images[0].publicUrl,
      variants: product.variants.map((v) => `${v.color || "-"}/${v.size || "-"} x${v.quantity ?? 0}`),
    });
    continue;
  }

  const [row] = await api("/rest/v1/products", {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({
      name: product.name,
      name_en: product.name_en || null,
      description_en: product.description_en || null,
      sku,
      category: product.category || "جينز",
      sale_price: Number(product.sale_price),
      description: product.description || null,
      image_url: images[0].publicUrl,
      image_public_id: images[0].objectPath,
      is_active: product.is_active !== false,
    }),
  });

  await api("/rest/v1/product_costs", {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ product_id: row.id, cost_price: Number(product.cost_price) }),
  });

  const variants = [];
  for (const variant of product.variants) {
    barcodeCounter += 1;
    const barcode = String(variant.barcode || `${Date.now()}${String(barcodeCounter).padStart(4, "0")}`);
    const [variantRow] = await api("/rest/v1/product_variants", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({
        product_id: row.id,
        barcode,
        size: variant.size ?? null,
        color: variant.color ?? null,
      }),
    });
    const quantity = Number(variant.quantity ?? 0);
    await api("/rest/v1/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({ variant_id: variantRow.id, quantity }),
    });
    if (quantity > 0) {
      await api("/rest/v1/stock_movements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          variant_id: variantRow.id,
          movement_type: "opening",
          quantity_delta: quantity,
          reason: "استيراد أولي",
        }),
      });
    }
    variants.push({ barcode, size: variant.size ?? null, color: variant.color ?? null, quantity });
  }

  report.push({ product: product.name, status: "imported", sku, product_id: row.id, image: images[0].publicUrl, variants });
}

console.log(JSON.stringify(report, null, 2));
const imported = report.filter((r) => r.status === "imported").length;
const dry = report.filter((r) => r.status === "dry-run").length;
const skipped = report.filter((r) => r.status === "skipped").length;
console.log(`\n${dryRun ? "dry run: " : ""}${imported} imported, ${dry} checked, ${skipped} skipped`);
