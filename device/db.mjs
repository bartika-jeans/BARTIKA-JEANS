// Local database: PGlite (real Postgres on WASM) + the Supabase compatibility shim,
// migrations, and a Postgres wire socket for PostgREST.
//
// The shim mirrors what Supabase's own bootstrap does, nothing more:
// - roles anon / authenticated / service_role / authenticator
// - auth schema with users, uid(), role(), jwt() reading PostgREST's request.jwt.claims
// - storage schema shells (product images move to local disk / buyer Cloudinary)
// - the default privileges Supabase grants, so per-migration revokes behave like production
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { HOST, PGLITE_PORT } from "./config.mjs";

const SHIM = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticator') then create role authenticator nologin; end if;
end $$;
alter role authenticator login;
grant anon, authenticated, service_role to authenticator;
grant usage on schema public to anon, authenticated;

create schema if not exists auth;
create schema if not exists storage;
create schema if not exists extensions;

create table if not exists auth.users(
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb default '{}',
  encrypted_password text,
  created_at timestamptz default now()
);

-- PostgREST v12 sets only request.jwt.claims; coalesce both exactly like Supabase's auth.uid().
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid $$;
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
    'anon'
  ) $$;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;

create table if not exists storage.buckets(id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table if not exists storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, created_at timestamptz default now(), metadata jsonb);

-- Supabase's bootstrap default privileges. Migrations revoke from PUBLIC/anon in places;
-- without these per-role grants those revokes would strip authenticated access too.
alter default privileges in schema public grant select on tables to anon;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

create schema if not exists _device;
create table if not exists _device.migrations(filename text primary key, applied_at timestamptz not null default now());
create table if not exists auth.refresh_tokens(
  token text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  revoked boolean not null default false,
  created_at timestamptz not null default now()
);
`;

export async function startDb(dataDir, migrationsDir, deviceMigrationsDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const started = Date.now();
  const db = new PGlite(dataDir);
  let socket = null;
  try {
  await db.waitReady;

  await db.exec(SHIM);

  // Shared migrations first, device-only migrations after: the device triggers must be
  // created on tables that already exist.
  const dirs = [migrationsDir, deviceMigrationsDir].filter(Boolean);
  const files = dirs.flatMap((dir) =>
    fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((f) => path.join(dir, f)));
  const { rows } = await db.query("select filename from _device.migrations");
  const applied = new Set(rows.map((r) => r.filename));
  let fresh = 0;
  for (const file of files) {
    if (applied.has(path.basename(file))) continue;
    // PGlite's exec uses the simple query protocol: one message is one implicit
    // transaction, so each file applies atomically (files with their own begin/commit
    // manage themselves). pgcrypto is unavailable on PGlite and unneeded:
    // gen_random_uuid() is core since PG 13.
    const sql = fs.readFileSync(file, "utf8")
      .replace(/create extension if not exists pgcrypto;/ig, "");
    await db.exec(sql);
    await db.query("insert into _device.migrations(filename) values ($1)", [path.basename(file)]);
    fresh++;
  }
  console.log(`[db] ready in ${Date.now() - started} ms; ${files.length} migrations, ${fresh} newly applied`);

  // PostgREST and the app share one PGlite session. A PostgREST startup probe can leave
  // that session inside an aborted or read-only transaction, and then every later write
  // from the app fails with 25P02 ("current transaction is aborted") or 25006
  // ("cannot execute UPDATE in a read-only transaction"). Roll back once and retry, so a
  // bad probe cannot make the till look broken.
  const rawQuery = db.query.bind(db);
  const rawExec = db.exec.bind(db);
  const isBroken = (e) => !!e && (e.code === "25P02" || e.code === "25006");
  let repairing = null;
  const repair = () => {
    if (!repairing) {
      repairing = rawExec("rollback")
        .catch(() => {})
        .then(() => { repairing = null; });
    }
    return repairing;
  };
  db.query = async (...args) => {
    try { return await rawQuery(...args); }
    catch (e) { if (!isBroken(e)) throw e; await repair(); return rawQuery(...args); }
  };
  db.exec = async (...args) => {
    try { return await rawExec(...args); }
    catch (e) { if (!isBroken(e)) throw e; await repair(); return rawExec(...args); }
  };

  // BARTIKA_DB_PORT lets a test run a second instance beside the real one; unset in the app.
  const wirePort = Number(process.env.BARTIKA_DB_PORT) || PGLITE_PORT;
  socket = new PGLiteSocketServer({ db, port: wirePort, host: HOST });
  await socket.start();
  console.log(`[db] postgres wire socket on ${HOST}:${wirePort}`);
  return { db, socket };
  } catch (error) {
    try { if (socket && typeof socket.stop === "function") await socket.stop(); } catch (_e) { /* best effort */ }
    try { await db.close(); } catch (_e) { /* preserve original error */ }
    throw error;
  }
}
