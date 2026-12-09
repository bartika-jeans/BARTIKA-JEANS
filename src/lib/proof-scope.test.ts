import { describe, expect, it } from "vitest";
import { PROOF_WINDOW_MS, proofScopeForDevice } from "./proof-scope";

describe("proof scope for a device token", () => {
  const now = Date.parse("2026-12-09T00:00:00Z");
  it("allows an order from inside the window", () => {
    expect(proofScopeForDevice(new Date(now - 10 * 86400_000).toISOString(), now)).toEqual({ allowed: true });
  });
  it("refuses an order older than the window with 410", () => {
    const d = proofScopeForDevice(new Date(now - PROOF_WINDOW_MS - 86400_000).toISOString(), now);
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.status).toBe(410);
  });
  it("treats a missing date as not found", () => {
    const d = proofScopeForDevice(null, now);
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.status).toBe(404);
  });
  it("allows the last moment inside the window", () => {
    expect(proofScopeForDevice(new Date(now - PROOF_WINDOW_MS + 1000).toISOString(), now)).toEqual({ allowed: true });
  });
});
