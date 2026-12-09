// Counter numbering with and without an explicit reserved number, on the real device migrations.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
const P = process.env.DEVICE_PAYLOAD || "/tmp/x203/resources/app.asar.unpacked";
const workDir = process.argv[2] || "/tmp/h/num1";
fs.rmSync(workDir, { recursive: true, force: true });
fs.mkdirSync(path.join(workDir, "device"), { recursive: true });
process.env.BARTIKA_DB_PORT = process.argv[3] || "5437";
const { startDb } = await import(`${P}/device/db.mjs`);
const { db } = await startDb(path.join(workDir, "device"), "/tmp/bjm/supabase/migrations", "/tmp/bjm/device/migrations");
const UID = "11111111-1111-1111-1111-111111111111", PID = "22222222-2222-2222-2222-222222222222", VID = "33333333-3333-3333-3333-333333333333";
await db.query(`insert into auth.users(id,email) values($1,'t@t.t') on conflict (id) do nothing`, [UID]);
await db.query(`update public.profiles set role='admin', is_active=true, max_discount_percent=100 where id=$1`, [UID]);
await db.query(`insert into public.products(id,name,sku,category,sale_price,is_active) values($1,'تيشيرت','SKU-1','t',500,true) on conflict (id) do nothing`, [PID]);
await db.query(`insert into public.product_variants(id,product_id,barcode) values($1,$2,'BC-1') on conflict (id) do nothing`, [VID, PID]);
await db.query(`insert into public.inventory(variant_id,quantity) values($1,10000) on conflict (variant_id) do nothing`, [VID]);
await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: UID, role: "authenticated" })]);
await db.query(`insert into public.invoice_number_blocks(device_code, from_no, to_no, next_no) values('proto', 1, 5, 1)`);
const next = async () => Number((await db.query("select next_no from public.invoice_number_blocks order by id desc limit 1")).rows[0].next_no);
const sell = async (explicit) => {
  const args = explicit == null
    ? [randomUUID(), JSON.stringify([{ variant_id: VID, quantity: 1 }]), JSON.stringify([{ method: "cash", amount: 500 }])]
    : [randomUUID(), JSON.stringify([{ variant_id: VID, quantity: 1 }]), JSON.stringify([{ method: "cash", amount: 500 }]), 0, null, explicit, "proto", null];
  const r = await db.query(`select public.create_sale($1,$2::jsonb,$3::jsonb${explicit == null ? "" : ",$4,$5,$6,$7,$8"}) as s`, args);
  return Number(r.rows[0].s.invoice_number);
};
// 1. the offline till: it takes a number through the route, then sends it with the sale
const taken = Number((await db.query("select public.take_device_invoice_number() as n")).rows[0].n);
const afterTake = await next();
const explicitStored = await sell(taken);
const afterExplicit = await next();
// 2. a sale that supplies no number at all still gets one from the block
const auto = await sell(null);
const afterAuto = await next();
// 3. a second explicit number keeps its value too
const taken2 = Number((await db.query("select public.take_device_invoice_number() as n")).rows[0].n);
const explicit2 = await sell(taken2);
const afterExplicit2 = await next();
console.log(JSON.stringify({
  label: "device database, real migrations including 0111, in-process, mock-free",
  explicit_case: { handed: taken, stored: explicitStored, block_next_after_take: afterTake, block_next_after_sale: afterExplicit, printed_equals_stored: taken === explicitStored, burned: afterExplicit - afterTake },
  auto_case: { stored: auto, block_next_after_sale: afterAuto, burned: afterAuto - afterExplicit },
  second_explicit: { handed: taken2, stored: explicit2, block_next_after_sale: afterExplicit2, printed_equals_stored: taken2 === explicit2 },
  all_distinct: new Set([explicitStored, auto, explicit2]).size === 3,
}, null, 1));
process.exit(0);
