/**
 * Pins the Windows app's settings file: which address the app opens, and that a sync token is never
 * written in the clear. The app is what the shop sells from, so a wrong address here is a shop that
 * opens the wrong site, and a readable token is a secret on disk.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";

const requireCjs = createRequire(import.meta.url);
const settings = requireCjs("../../desktop/windows/settings.cjs") as {
  DEFAULT_ORIGIN: string;
  dashboardUrl(origin: string): string;
  load(dir: string, deps?: Record<string, unknown>): { origin: string; originSource: string; syncToken: string; tokenState: string };
  maskToken(value: string): string;
  normaliseOrigin(value: string): string | null;
  resolve(input: { stored?: string; env?: string; fallback?: string }): { origin: string; source: string };
  save(dir: string, values: { appUrl?: string; syncToken?: string }, deps?: Record<string, unknown>): { ok: boolean; error?: string };
  settingsPath(dir: string): string;
};

const dirs: string[] = [];
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "bartika-settings-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const encrypt = (text: string) => "enc:" + Buffer.from(text, "utf8").toString("base64");
const decrypt = (blob: string) =>
  blob.startsWith("enc:") ? Buffer.from(blob.slice(4), "base64").toString("utf8") : null;

describe("windows app settings", () => {
  it("only accepts an https address with a real host and no login", () => {
    expect(settings.normaliseOrigin("https://bartika-jeans.vercel.app/dashboard")).toBe("https://bartika-jeans.vercel.app");
    expect(settings.normaliseOrigin("  https://shop.example.com/  ")).toBe("https://shop.example.com");
    expect(settings.normaliseOrigin("http://bartika-jeans.vercel.app")).toBeNull();
    expect(settings.normaliseOrigin("https://user:pass@shop.example.com")).toBeNull();
    expect(settings.normaliseOrigin("https://localhost")).toBeNull();
    expect(settings.normaliseOrigin("")).toBeNull();
  });

  it("opens the dashboard of the saved address", () => {
    expect(settings.dashboardUrl("https://shop.example.com")).toBe("https://shop.example.com/dashboard");
    expect(settings.dashboardUrl("https://shop.example.com/")).toBe("https://shop.example.com/dashboard");
  });

  it("prefers what the shop saved, then the environment, then the built-in address", () => {
    expect(settings.resolve({ stored: "https://a.example.com", env: "https://b.example.com", fallback: settings.DEFAULT_ORIGIN }).source).toBe("saved");
    expect(settings.resolve({ stored: "not a url", env: "https://b.example.com", fallback: settings.DEFAULT_ORIGIN })).toEqual({ origin: "https://b.example.com", source: "env" });
    expect(settings.resolve({ stored: "", env: "", fallback: settings.DEFAULT_ORIGIN })).toEqual({ origin: settings.DEFAULT_ORIGIN, source: "built-in" });
  });

  it("shows a token on screen without showing it", () => {
    expect(settings.maskToken("abcd1234wxyz")).toBe("••••wxyz");
    expect(settings.maskToken("abc")).toBe("••••");
    expect(settings.maskToken("")).toBe("");
  });

  it("saves the address and keeps the token encrypted", () => {
    const dir = tempDir();
    const saved = settings.save(dir, { appUrl: "https://shop.example.com/dashboard", syncToken: "tok-123456" }, { encrypt });
    expect(saved.ok).toBe(true);
    const onDisk = readFileSync(settings.settingsPath(dir), "utf8");
    expect(onDisk).toContain("https://shop.example.com");
    expect(onDisk).not.toContain("tok-123456");
    const loaded = settings.load(dir, { decrypt });
    expect(loaded).toMatchObject({ origin: "https://shop.example.com", originSource: "saved", syncToken: "tok-123456", tokenState: "saved" });
  });

  it("refuses to store a token when the machine cannot encrypt it", () => {
    const dir = tempDir();
    const saved = settings.save(dir, { appUrl: "https://shop.example.com", syncToken: "tok-123456" }, { encrypt: () => null });
    expect(saved.ok).toBe(false);
    expect(saved.error).toBeTruthy();
    expect(settings.load(dir, { decrypt }).syncToken).toBe("");
  });

  it("reports a token it cannot decrypt instead of pretending it has one", () => {
    const dir = tempDir();
    settings.save(dir, { appUrl: "https://shop.example.com", syncToken: "tok-123456" }, { encrypt });
    const loaded = settings.load(dir, { decrypt: () => null });
    expect(loaded.syncToken).toBe("");
    expect(loaded.tokenState).toBe("unreadable");
  });

  it("clears the token when it is saved empty", () => {
    const dir = tempDir();
    settings.save(dir, { appUrl: "https://shop.example.com", syncToken: "tok-123456" }, { encrypt });
    settings.save(dir, { appUrl: "https://shop.example.com", syncToken: "" }, { encrypt });
    expect(readFileSync(settings.settingsPath(dir), "utf8")).not.toContain("syncToken");
    expect(settings.load(dir, { decrypt }).syncToken).toBe("");
  });
});
