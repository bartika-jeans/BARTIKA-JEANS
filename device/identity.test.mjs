import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { preserveDeviceIdentity, restoreDeviceIdentityFromSiblings } from "./identity.mjs";

const roots = [];
function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bartika-identity-"));
  roots.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("preserveDeviceIdentity", () => {
  it("copies device registration files without copying database files", () => {
    const source = tempDir();
    const target = path.join(tempDir(), "recovered");
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(source, "cloud-sync.json"), '{"url":"https://example.test"}');
    fs.writeFileSync(path.join(source, "cloud-token.json"), '{"token":"device-token"}');
    fs.writeFileSync(path.join(source, "install-id.txt"), "stable-install-id");
    fs.writeFileSync(path.join(source, "data.mv"), "database-bytes");

    const copied = preserveDeviceIdentity(source, target);

    expect(copied.sort()).toEqual(["cloud-sync.json", "cloud-token.json", "install-id.txt"]);
    expect(fs.readFileSync(path.join(target, "cloud-token.json"), "utf8")).toContain("device-token");
    expect(fs.existsSync(path.join(target, "data.mv"))).toBe(false);
  });

  it("does not overwrite identity files already present in the target", () => {
    const source = tempDir();
    const target = tempDir();
    fs.writeFileSync(path.join(source, "install-id.txt"), "old-install-id");
    fs.writeFileSync(path.join(target, "install-id.txt"), "newer-install-id");

    const copied = preserveDeviceIdentity(source, target);

    expect(copied).toEqual([]);
    expect(fs.readFileSync(path.join(target, "install-id.txt"), "utf8")).toBe("newer-install-id");
  });
});

describe("restoreDeviceIdentityFromSiblings", () => {
  it("recovers identity from the .broken folder created by 1.0.3", () => {
    const parent = tempDir();
    const active = path.join(parent, "shop-data");
    const broken = path.join(parent, "shop-data.broken-2026-12-16T21-40-00-000Z");
    fs.mkdirSync(active);
    fs.mkdirSync(broken);
    fs.writeFileSync(path.join(active, "cloud-sync.json"), '{"url":"https://bartika-jeans.vercel.app"}');
    fs.writeFileSync(path.join(broken, "cloud-token.json"), '{"token":"kept-token"}');
    fs.writeFileSync(path.join(broken, "install-id.txt"), "old-stable-install-id");
    fs.writeFileSync(path.join(broken, "database.bin"), "must-not-copy");

    const copied = restoreDeviceIdentityFromSiblings(active);

    expect(copied.sort()).toEqual(["cloud-token.json", "install-id.txt"]);
    expect(fs.readFileSync(path.join(active, "cloud-token.json"), "utf8")).toContain("kept-token");
    expect(fs.readFileSync(path.join(active, "install-id.txt"), "utf8")).toBe("old-stable-install-id");
    expect(fs.existsSync(path.join(active, "database.bin"))).toBe(false);
    expect(fs.readFileSync(path.join(active, "cloud-sync.json"), "utf8")).toContain("bartika-jeans.vercel.app");
  });

  it("recovers identity from the original folder when active data is .recovered-*", () => {
    const parent = tempDir();
    const original = path.join(parent, "shop-data");
    const active = path.join(parent, "shop-data.recovered-2026-12-16T21-40-00-000Z");
    fs.mkdirSync(original);
    fs.mkdirSync(active);
    fs.writeFileSync(path.join(original, "cloud-token.json"), '{"token":"old-token"}');
    fs.writeFileSync(path.join(original, "install-id.txt"), "original-install-id");

    const copied = restoreDeviceIdentityFromSiblings(active);

    expect(copied.sort()).toEqual(["cloud-token.json", "install-id.txt"]);
    expect(fs.readFileSync(path.join(active, "install-id.txt"), "utf8")).toBe("original-install-id");
  });
});
