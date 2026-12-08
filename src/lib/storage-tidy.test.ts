import { describe, expect, it } from "vitest";
import { SUPERSEDED_ARTIFACTS, isApprovedForRemoval } from "./storage-tidy";

describe("approved deletions", () => {
  it("names only the old installers and the duplicated shop-device set", () => {
    expect(SUPERSEDED_ARTIFACTS).toHaveLength(20);
    for (const item of SUPERSEDED_ARTIFACTS) {
      expect(item.name).toMatch(/^(BARTIKA-JEANS-1\.9\.(7|8|9)-Setup|BARTIKA-JEANS-1\.9\.10|SHOP-DEVICE-0\.2\.0-Setupb)\.part[0-3]$/);
    }
  });

  // The permission is the list itself: a keystore, a backup file or the current build must never
  // be reachable from this code path, whatever the caller asks for.
  it("never touches keys, keystores or backup files", () => {
    for (const item of SUPERSEDED_ARTIFACTS) {
      expect(item.name.toLowerCase()).not.toContain("key");
      expect(item.name.toLowerCase()).not.toContain("backup");
    }
  });

  it("matches exactly, so a lookalike name is refused", () => {
    expect(isApprovedForRemoval("bartika-private", "BARTIKA-JEANS-1.9.9-Setup.part0")).toBe(true);
    expect(isApprovedForRemoval("bartika-private", "BARTIKA-JEANS-1.9.10.part0")).toBe(true);
    expect(isApprovedForRemoval("bartika-private", "BARTIKA-JEANS-1.9.11.part0")).toBe(false);
    expect(isApprovedForRemoval("bartika-private", "BARTIKA-JEANS-1.9.21-Setup.part0")).toBe(false);
    expect(isApprovedForRemoval("bartika-private", "keys/bartika-keystore-backup.tar.gz.gpg")).toBe(false);
    expect(isApprovedForRemoval("downloads", "SHOP-DEVICE-0.2.0-Setup.part0")).toBe(false);
    expect(isApprovedForRemoval("bartika-private", "SHOP-DEVICE-0.2.0-Setupb.part0")).toBe(false);
  });
});
