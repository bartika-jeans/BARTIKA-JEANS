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

  it("repairs cloud login accounts without importing or overwriting existing shop data", async () => {
    const { dataDir, configPath } = makeDataDir();
    fs.writeFileSync(path.join(dataDir, "cloud-token.json"), JSON.stringify({ token: "bkdev_existing-token" }));
    const queries = [];
    const db = {
      query: vi.fn(async (sql, params = []) => {
        queries.push({ sql, params });
        if (sql.includes("count(*)::int as c from public.products")) return { rows: [{ c: 4 }] };
        if (sql.includes("select id from auth.users")) return { rows: [] };
        return { rows: [] };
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

  it("does not require an enrollment code when this device already has a token", async () => {
    const { dataDir, configPath } = makeDataDir();
    fs.writeFileSync(path.join(dataDir, "cloud-token.json"), JSON.stringify({ token: "bkdev_existing-token" }));
    const fetch = vi.fn();
    globalThis.fetch = fetch;

    const result = await bootstrapFromCloud({
      db: { query: vi.fn().mockResolvedValue({ rows: [{ c: 1 }] }) },
      configPath,
      dataDir,
    });

    expect(result).toEqual({ loaded: false, reason: "already has data" });
    expect(fetch).not.toHaveBeenCalled();
  });
});
