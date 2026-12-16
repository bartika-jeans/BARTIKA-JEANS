import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { preserveDeviceIdentity } from "./identity.mjs";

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
