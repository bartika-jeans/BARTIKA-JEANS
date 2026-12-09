// The counter's write paths, one process, one database, no cloud at all.
// usage: node scripts/offline-test/flows.mjs <dataDir> [moreSales]
const P = process.env.DEVICE_PAYLOAD || "/tmp/x202/resources/app.asar.unpacked";
const dataDir = process.argv[2];
const more = Number(process.argv[3] || 0);
const { startDb } = await import(`${P}/device/db.mjs`);
const { db } = await startDb(dataDir, "/tmp/bjm/supabase/migrations", "/tmp/bjm/device/migrations");

const UID = "11111111-1111-1111-1111-111111111111";
const PID = "22222222-2222-2222-2222-222222222222";
const VID = "33333333-3333-3333-3333-333333333333";
const CID = "44444444-4444-4444-4444-444444444444";

await db.query(`insert into auth.users(id,email) values($1,$2) on conflict (id) do nothing`, [UID, "t@t.t"]);
await db.query(`update public.profiles set role='admin', is_active=true, max_discount_percent=100 where id=$1`, [UID]);
await db.query(`insert into public.products(id,name,sku,category,sale_price,is_active) values($1,'تيشيرت','SKU-1','t',500,true) on conflict (id) do nothing`, [PID]);
await db.query(`insert into public.product_variants(id,product_id,barcode) values($1,$2,'BC-1') on conflict (id) do nothing`, [VID, PID]);
await db.query(`insert into public.inventory(variant_id,quantity) values($1,10000) on conflict (variant_id) do nothing`, [VID]);
await db.query(`insert into public.customers(id,name,phone) values($1,'عميل','01000000000') on conflict (id) do nothing`, [CID]);
await db.query(
  "insert into public.invoice_number_blocks(device_code,from_no,to_no,next_no) select 'dev',$1,$2,$1 where not exists (select 1 from public.invoice_number_blocks)",
  [5000, 5199],
);
await db.query(`insert into public.coupons(code,kind,value,min_total,is_active) values('EID10','percent',10,0,true) on conflict (code) do nothing`).catch((e) => console.log("coupon seed:", e.message));
await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: UID, role: "authenticated" })]);
await db.query("select public.set_customer_credit_limit($1,$2)", [CID, 5000]).catch((e) => console.log("credit limit:", e.message));

const out = { dataDir };
const sale = async (payments, opts = {}) => {
  const r = await db.query(
    "select public.create_sale($1,$2::jsonb,$3::jsonb,$4,$5,$6,$7,$8) as s",
    [
      crypto.randomUUID(),
      JSON.stringify([{ variant_id: VID, quantity: 1 }]),
      JSON.stringify(payments),
      opts.discount || 0,
      opts.phone || null,
      null,
      null,
      opts.coupon || null,
    ],
  );
  return r.rows[0].s;
};

try { out.cash = await sale([{ method: "cash", amount: 500 }]); } catch (e) { out.cash = "ERR " + e.message; }
try { out.credit = await sale([{ method: "cash", amount: 200 }], { phone: "01000000000" }); } catch (e) { out.credit = "ERR " + e.message; }
try { out.coupon = await sale([{ method: "cash", amount: 450 }], { coupon: "EID10" }); } catch (e) { out.coupon = "ERR " + e.message; }
try {
  const l = await db.query("select public.create_layaway($1,$2,$3::jsonb,$4,$5) as l", [
    CID, new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10),
    JSON.stringify([{ variant_id: VID, quantity: 1 }]), 100, "اختبار أوفلاين",
  ]);
  out.layaway = l.rows[0].l;
  const id = l.rows[0].l && (l.rows[0].l.id || l.rows[0].l.layaway_id);
  if (id) {
    out.layaway_payment = (await db.query("select public.add_layaway_payment($1,$2,$3,$4) as p", [id, 200, "cash", null])).rows[0].p;
    out.layaway_payment2 = (await db.query("select public.add_layaway_payment($1,$2,$3,$4) as p", [id, 200, "cash", null])).rows[0].p;
    out.layaway_complete = (await db.query("select public.complete_layaway($1) as c", [id])).rows[0].c;
  }
} catch (e) { out.layaway = "ERR " + e.message; }
try {
  const first = out.cash && out.cash.id;
  if (first) {
    const line = (await db.query("select id from public.sale_items where sale_id=$1 limit 1", [first])).rows[0];
    out.exchange = (await db.query("select public.process_sale_exchange($1,$2,$3,$4::jsonb,$5,$6) as x", [
      first, "تجربة أوفلاين", "voluntary", JSON.stringify([{ sale_item_id: line && line.id, quantity: 1 }]), "cash", null,
    ])).rows[0].x;
  }
} catch (e) { out.exchange = "ERR " + e.message; }
for (let i = 0; i < more; i++) {
  try { await sale([{ method: "cash", amount: 500 }]); } catch (e) { out["extra" + i] = "ERR " + e.message; }
}
const sales = await db.query("select invoice_number, total, paid, due, status from public.sales order by invoice_number");
out.invoice_numbers = sales.rows.map((r) => Number(r.invoice_number));
out.status = (await db.query("select public.invoice_block_status() as s")).rows[0].s;
out.sales_rows = sales.rows.map((r) => ({ n: Number(r.invoice_number), total: Number(r.total), due: Number(r.due), status: r.status }));
console.log(JSON.stringify(out, null, 1));
process.exit(0);
