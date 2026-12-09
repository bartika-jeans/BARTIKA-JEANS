import { describe, expect, it } from "vitest";
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore -- plain ESM helper shared with the publish script
import { compareVersions, parseLatestYml } from "../../scripts/lib/update-feed.mjs";

const REAL = `version: 2.0.2
files:
  - url: BARTIKA-JEANS-2.0.2-Windows-Setup.exe
    sha512: 3q2+7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==
    size: 151638109
path: BARTIKA-JEANS-2.0.2-Windows-Setup.exe
sha512: 3q2+7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==
releaseDate: '2026-12-09T02:40:00.000Z'
`;

describe("latest.yml", () => {
  it("accepts a real electron-builder feed", () => {
    const out = parseLatestYml(REAL) as { ok: boolean; feed?: { version: string; path: string; files: { size: number }[] } };
    expect(out.ok).toBe(true);
    if (out.ok && out.feed) {
      expect(out.feed.version).toBe("2.0.2");
      expect(out.feed.path).toBe("BARTIKA-JEANS-2.0.2-Windows-Setup.exe");
      expect(out.feed.files[0].size).toBe(151638109);
    }
  });

  it("rejects a feed with no version", () => {
    const out = parseLatestYml(REAL.replace("version: 2.0.2\n", ""));
    expect(out.ok).toBe(false);
  });

  it("rejects a file entry with no sha512", () => {
    const broken = REAL.replace(/    sha512: .*\n/, "");
    const out = parseLatestYml(broken);
    expect(out.ok).toBe(false);
  });

  it("rejects a file entry with no size", () => {
    const out = parseLatestYml(REAL.replace("    size: 151638109\n", ""));
    expect(out.ok).toBe(false);
  });

  it("rejects text that is not yaml", () => {
    expect(parseLatestYml("::: not yaml :::").ok).toBe(false);
  });
});

describe("compareVersions", () => {
  it("orders dotted versions", () => {
    expect(compareVersions("2.0.2", "2.0.1")).toBeGreaterThan(0);
    expect(compareVersions("2.0.1", "2.0.1")).toBe(0);
    expect(compareVersions("2.0.1", "2.0.10")).toBeLessThan(0);
  });
});
