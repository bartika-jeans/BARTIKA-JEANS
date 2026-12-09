import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readCachedProof, saveProof, hasCachedProof } from "./proof-cache";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "proof-cache-"));
  process.env.BARTIKA_DATA_DIR = dir;
});
afterEach(() => {
  delete process.env.BARTIKA_DATA_DIR;
  fs.rmSync(dir, { recursive: true, force: true });
});

const ORDER = "b8f5ea19-3f21-4dd9-8b01-cbc084ac2f73";

describe("proof cache", () => {
  it("returns the bytes it saved, with no connection involved", () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
    expect(saveProof(ORDER, "cld:a/b/c.jpg", bytes)).toBe(true);
    expect(hasCachedProof(ORDER, "cld:a/b/c.jpg")).toBe(true);
    expect(readCachedProof(ORDER, "cld:a/b/c.jpg")).toEqual(bytes);
  });

  it("refetches when the server object changed", () => {
    saveProof(ORDER, "cld:a/b/old.jpg", Buffer.from([1, 2]));
    expect(readCachedProof(ORDER, "cld:a/b/new.jpg")).toBeNull();
    expect(hasCachedProof(ORDER, "cld:a/b/new.jpg")).toBe(false);
  });

  it("says nothing is cached when nothing was saved", () => {
    expect(readCachedProof(ORDER, "cld:a/b/c.jpg")).toBeNull();
  });

  it("is inert when the app has no data folder", () => {
    delete process.env.BARTIKA_DATA_DIR;
    expect(saveProof(ORDER, "cld:a/b/c.jpg", Buffer.from([1]))).toBe(false);
    expect(readCachedProof(ORDER, "cld:a/b/c.jpg")).toBeNull();
  });
});
