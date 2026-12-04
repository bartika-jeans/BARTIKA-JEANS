// First-boot data load for the BARTIKA device build.
//
// The sellable template ships with no seed file and starts empty. The Bartika
// installer carries device/seed/bartika-seed.json (kept out of the repo: it holds
// the shop's real customers and invoices) and this loads it into a fresh database
// once, so the app opens with the real catalog, invoices and accounts.
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { hashPassword } from "./config.mjs";

// Parents before children. Tables the build does not have are skipped.
const ORDER = [
  "store_settings", "suppliers", "customers", "profiles",
  "products", "product_variants", "product_costs", "inventory",
  "cash_sessions", "online_orders", "online_order_items", "online_order_payments",
  "sales", "sale_items", "sale_item_costs", "payments",
  "stock_movements", "exchanges", "exchange_items", "expenses", "supplier_payments",
  "notifications", "audit_log", "device_licences",
];

export async function seedIfEmpty(db, seedFile, dataDir) {
  if (!seedFile || !fs.existsSync(seedFile)) return { seeded: false, reason: "no seed file" };
  const probe = await db.query("select count(*)::int as c from public.products").catch(() => ({ rows: [{ c: 0 }] }));
  if ((probe.rows[0]?.c || 0) > 0) return { seeded: false, reason: "database already has data" };

  const data = JSON.parse(fs.readFileSync(seedFile, "utf8"));
  const loaded = {};
  const skipped = [];

  // Every seeded sale needs its seller to exist. The export has no auth rows, so the
  // admin is created here with a random first-login password written next to the data
  // dir: the owner reads it once and changes it. Nothing is hard-coded in the repo.
  const admin = data.profiles?.[0];
  if (admin?.id) {
    const password = randomBytes(9).toString("base64url");
    await db.query(
      "insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values ($1,$2,$3,$4) on conflict (id) do nothing",
      [admin.id, admin.email || "admin@bartika.local", hashPassword(password), JSON.stringify({})]);
    fs.writeFileSync(path.join(path.dirname(dataDir), "FIRST-LOGIN.txt"),
      `email: ${admin.email || "admin@bartika.local"}\npassword: ${password}\nChange it after signing in.\n`);
    loaded["auth.users"] = 1;
  }

  // The sale trigger refuses historical invoices unless a shift is open; the seed
  // carries the exact shifts they belong to, so it is off for the load.
  await db.query("alter table public.sales disable trigger user").catch(() => {});
  try {
    for (const table of ORDER) {
      const rows = data[table];
      if (!Array.isArray(rows) || !rows.length) continue;
      const exists = await db.query(
        "select 1 from information_schema.tables where table_schema='public' and table_name=$1", [table]);
      if (!exists.rows.length) { skipped.push(table); continue; }
      const cols = (await db.query(
        "select column_name from information_schema.columns where table_schema='public' and table_name=$1 and is_generated='NEVER' order by ordinal_position",
        [table])).rows.map((r) => r.column_name);
      const payload = JSON.stringify(rows.map((r) => {
        const o = {};
        for (const c of cols) if (r[c] !== undefined) o[c] = r[c];
        return o;
      }));
      const list = cols.map((c) => '"' + c + '"').join(",");
      // Migrations insert a default settings row; the real one replaces it.
      if (table === "store_settings") await db.query("delete from public.store_settings").catch(() => {});
      // The auth insert above fires the app's own profile trigger; the seeded row replaces it.
      if (table === "profiles") await db.query("delete from public.profiles where id = any($1::uuid[])", [rows.map((r) => r.id)]).catch(() => {});
      try {
        await db.query(
          `insert into public."${table}" (${list}) overriding system value select ${list} from json_populate_recordset(null::public."${table}", $1::json)`,
          [payload]);
        loaded[table] = rows.length;
      } catch (e) {
        skipped.push(`${table} (${String(e.message).slice(0, 90)})`);
      }
    }
  } finally {
    await db.query("alter table public.sales enable trigger user").catch(() => {});
  }

  return { seeded: true, loaded, skipped };
}
