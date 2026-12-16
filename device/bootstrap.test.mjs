import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bootstrapFromCloud } from "./bootstrap.mjs";
import { startSync } from "./sync.mjs";

const roots = [];
const originalFetch = globalThis.fetch;

function makeDataDir() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bartika-bootstrap-"));
  roots.push(root);
  const dataDir = path.join(root, "shop-data");
  fs.mkdirSync(dataDir, { recursive: true });
  const configPath = path.join(dataDir, "cloud-sync.json");
  fs.writeFileSync(configPath, JSON.stringify({
    url: "https://bartika-jeans.vercel.app",
    device: "bartika-laptop",
  }));
  return { dataDir, configPath };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("bootstrapFromCloud enrollment gate", () => {
  it("does not attempt cloud registration until the owner supplies an enrollment code", async () => {
    const { dataDir, configPath } = makeDataDir();
    const fetch = vi.fn();
    globalThis.fetch = fetch;

    const result = await bootstrapFromCloud({
      db: { query: vi.fn() },
      configPath,
      dataDir,
    });

    expect(result).toEqual({ loaded: false, reason: "device enrollment required" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not keep registering from the background sync loop before enrollment", async () => {
    const { dataDir, configPath } = makeDataDir();
    const fetch = vi.fn();
    globalThis.fetch = fetch;
    const db = { query: vi.fn() };
    const worker = startSync({ db, configPath, dataDir });
    await worker.tick();
    worker.stop();

    expect(fetch).not.toHaveBeenCalled();
    expect(db.query).not.toHaveBeenCalled();
  });

  it("preserves local sales even when the products table is empty", async () => {
    const { dataDir, configPath } = makeDataDir();
    fs.writeFileSync(path.join(dataDir, "cloud-token.json"), JSON.stringify({ token: "bkdev_existing-token" }));
    const queries = [];
    const db = {
      query: vi.fn(async (sql, params = []) => {
        queries.push({ sql, params });
        if (sql.includes("information_schema.tables")) return { rows: [{ table_name: "products" }, { table_name: "sales" }, { table_name: "store_settings" }, { table_name: "device_sync_state" }] };
        if (sql.includes('from public."products"')) return { rows: [{ has_rows: false }] };
        if (sql.includes('from public."sales"')) return { rows: [{ has_rows: true }] };
        if (sql.includes("select id from auth.users")) return { rows: [] };
        return { rows: [{ c: 0 }] };
      }),
    };
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        products: [{ id: "product-1" }],
        auth_users: [{ id: "user-1", email: "owner@example.test" }],
        profiles: [{
          id: "user-1",
          full_name: "Owner",
          role: "admin",
          is_active: true,
          max_discount_percent: 100,
          created_at: "2026-01-01T00:00:00.000Z",
        }],
      }),
    });

    const result = await bootstrapFromCloud({ db, configPath, dataDir });

    expect(result.mode).toBe("accounts_only");
    expect(result.accountsSynced).toBe(1);
    expect(queries.some((entry) => entry.sql.includes("insert into public.sales"))).toBe(false);
    expect(queries.some((entry) => entry.sql.includes("insert into public.products"))).toBe(false);
  });

  it("picks up a device token saved after the background sync worker has started", async () => {
    const { dataDir, configPath } = makeDataDir();
    const db = {
      query: vi.fn(async (sql) => {
        if (sql.includes("select seq, entity, entity_id, op, payload")) return { rows: [] };
        if (sql.includes("select from public.invoice_number_blocks")) return { rows: [] };
        return { rows: [] };
      }),
    };
    const fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      text: async () => "temporary test response",
    });
    globalThis.fetch = fetch;
    const worker = startSync({ db, configPath, dataDir });

    await worker.tick();
    expect(fetch).not.toHaveBeenCalled();

    fs.writeFileSync(path.join(dataDir, "cloud-token.json"), JSON.stringify({ token: "bkdev_registered-token" }));
    await worker.tick();
    worker.stop();

    expect(fetch).toHaveBeenCalledWith(
      "https://bartika-jeans.vercel.app/api/device/invoice-block",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "x-device-token": "bkdev_registered-token" }),
      }),
    );
  });

  it("uses an existing device token to repair login accounts without overwriting shop data", async () => {
    const { dataDir, configPath } = makeDataDir();
    fs.writeFileSync(path.join(dataDir, "cloud-token.json"), JSON.stringify({ token: "bkdev_existing-token" }));
    const queries = [];
    const db = {
      query: vi.fn(async (sql, params = []) => {
        queries.push({ sql, params });
        if (sql.includes("information_schema.tables")) return { rows: [{ table_name: "products" }, { table_name: "sales" }, { table_name: "store_settings" }, { table_name: "device_sync_state" }] };
        if (sql.includes('from public."products"')) return { rows: [{ has_rows: true }] };
        if (sql.includes('from public."sales"')) return { rows: [{ has_rows: false }] };
        if (sql.includes("select id from auth.users")) return { rows: [] };
        return { rows: [{ c: 0 }] };
      }),
    };
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        products: [{ id: "product-1" }],
        auth_users: [{ id: "user-1", email: "owner@example.test" }],
        profiles: [{
          id: "user-1",
          full_name: "Owner",
          role: "admin",
          is_active: true,
          max_discount_percent: 100,
          created_at: "2026-01-01T00:00:00.000Z",
        }],
      }),
    });

    const result = await bootstrapFromCloud({
      db,
      configPath,
      dataDir,
    });

    expect(result.mode).toBe("accounts_only");
    expect(result.accountsSynced).toBe(1);
    expect(queries.some((entry) => entry.sql.includes("insert into auth.users"))).toBe(true);
    expect(queries.some((entry) => entry.sql.includes("insert into public.profiles"))).toBe(true);
    expect(queries.some((entry) => entry.sql.includes("insert into public.products"))).toBe(false);
  });

});
