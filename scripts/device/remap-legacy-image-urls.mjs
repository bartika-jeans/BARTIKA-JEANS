// Rewrites product image URLs that point at the retired Supabase project's public
// bucket to the Cloudinary URL the same product uses now.
//
// The device seed is exported from the shop's database and keeps a copy of every
// product row inside its audit-log entries. Products moved to Cloudinary, but those
// historical copies still name the old project's storage objects, which stop loading
// once that project retires. Run this on the exported seed before bundling it:
//
//   node scripts/device/remap-legacy-image-urls.mjs /path/to/bartika-seed.json
//
// The replacement comes from the seed itself: each audit entry names the product it
// belongs to (entity_id), and the products table carries that product's current
// image_url. Nothing is hard-coded. Idempotent.
import fs from "node:fs";

const file = process.argv[2];
if (!file) {
    console.error("usage: node scripts/device/remap-legacy-image-urls.mjs <seed.json>");
    process.exit(2);
}

const data = JSON.parse(fs.readFileSync(file, "utf8"));

const currentImage = new Map();
for (const product of data.products || []) {
    const url = product.image_url || "";
    if (product.id && /^https:\/\/res\.cloudinary\.com\//.test(url)) currentImage.set(product.id, url);
}

const isLegacy = (url) => /^https?:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/public\//i.test(url || "");

let changed = 0;
const unmatched = [];

for (const entry of data.audit_logs || []) {
    const details = entry.details;
    if (!details || typeof details !== "object") continue;
    const replacement = entry.entity_type === "products" ? currentImage.get(entry.entity_id) : undefined;
    for (const side of ["new", "old"]) {
        const row = details[side];
        if (!row || typeof row !== "object" || !isLegacy(row.image_url)) continue;
        if (!replacement) { unmatched.push(row.image_url); continue; }
        row.image_url = replacement;
        changed += 1;
    }
}

if (changed) fs.writeFileSync(file, JSON.stringify(data));
console.log(JSON.stringify({ file, changed, unmatched: unmatched.length, unmatchedSample: unmatched.slice(0, 3) }, null, 1));
