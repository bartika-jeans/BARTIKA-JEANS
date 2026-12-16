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
  if (!(await isEmptyDatabase(db))) return { seeded: false, reason: "database already has data" };
  const data = JSON.parse(fs.readFileSync(seedFile, "utf8"));
  return loadData(db, data, dataDir);
}

/** True only when the laptop has no operational shop data (a genuinely fresh install).
 * Check every public table, not a hand-maintained subset: a sale, supplier payment,
 * reservation, or pending outbox row must be enough to prevent a full snapshot import.
 * Only the two migration-created singleton rows below are ignored on a fresh database.
 * Any uncertainty is treated as non-empty so bootstrap can never overwrite local work.
 */
export async function isEmptyDatabase(db) {
  let tables;
  try {
    const result = await db.query(
      `select table_name
         from information_schema.tables
        where table_schema = 'public'
          and table_type = 'BASE TABLE'
        order by table_name`,
    );
    tables = result.rows || [];
  } catch {
    return false;
  }

  const migrationSingletons = new Set(["store_settings", "device_sync_state"]);
  let checked = 0;

  for (const row of tables) {
    const table = String(row.table_name || "");
    if (!table || migrationSingletons.has(table)) continue;
    checked++;

    // table_name came from information_schema; quote it as an identifier, never as SQL input.
    const identifier = table.replace(/"/g, '""');
    try {
      const result = await db.query(
        `select exists(select 1 from public."${identifier}" limit 1) as has_rows`,
      );
      if (result.rows[0]?.has_rows === true) return false;
    } catch {
      return false;
    }
  }

  // Missing/partial schema is not proof of an empty shop.
  return checked > 0;
}

/**
 * Loads a shop snapshot into an empty local database. The same loader serves the
 * private seed file (a build that carries the shop's data) and the first-run pull
 * from the cloud (a public build that carries none).
 */
export async function loadData(db, data, dataDir) {
  const loaded = {};
  const skipped = [];

  // Every seeded sale needs its seller to exist. The export has no auth rows, so the
  // admin is created here with a random first-login password written next to the data
  // dir: the owner reads it once and changes it. Nothing is hard-coded in the repo.
  if (Array.isArray(data.auth_users) && data.auth_users.length) {
    // Cloud pull: his own account. The password is unusable until he signs in once with
    // the real one, which the laptop checks against the cloud and then keeps as a local hash.
    for (const u of data.auth_users) {
      await db.query(
        "insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values ($1,$2,$3,$4) on conflict (id) do nothing",
        [u.id, u.email, hashPassword(randomBytes(24).toString("base64url")), JSON.stringify({})]);
    }
    loaded["auth.users"] = data.auth_users.length;
  } else {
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

  // Seeded invoices were written with OVERRIDING SYSTEM VALUE, which does not move the
  // identity sequence. Without this the first new sale on a fresh laptop collides with
  // the last seeded invoice number and the checkout fails. Push every identity sequence
  // past the highest value actually present.
  await db.query(`
    do $$
    declare r record; v_max bigint;
    begin
      for r in
        select c.table_name, c.column_name
        from information_schema.columns c
        join information_schema.tables t
          on t.table_schema = c.table_schema and t.table_name = c.table_name
        where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.is_identity = 'YES'
      loop
        execute format('select coalesce(max(%I), 0) from public.%I', r.column_name, r.table_name) into v_max;
        if v_max > 0 then
          perform setval(pg_get_serial_sequence(format('public.%I', r.table_name), r.column_name), v_max);
        end if;
      end loop;
    end $$;`).catch((e) => { console.warn("sequence advance failed:", e.message); });

  // The seed is the laptop's starting point, not work done on it: it must not queue
  // thousands of rows for the cloud. Only real operations from here on are synced.
  await db.query("delete from public.device_outbox").catch(() => {});

  return { seeded: true, loaded, skipped };
}
