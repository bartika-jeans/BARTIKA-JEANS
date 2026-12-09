import { describe, expect, it } from "vitest";
import { proofMessage, proofSource } from "./proof-source";

describe("proofSource", () => {
  it("reads the proof directly where Cloudinary is configured", () => {
    expect(proofSource({ cloudinaryConfigured: true })).toBe("cloudinary");
  });

  it("asks the shop server from the packaged app", () => {
    expect(proofSource({ cloudinaryConfigured: false, deviceToken: "t", cloudUrl: "https://x" })).toBe("device");
  });

  it("is honest when the app has neither", () => {
    expect(proofSource({ cloudinaryConfigured: false, deviceToken: "", cloudUrl: "https://x" })).toBe("none");
    expect(proofSource({ cloudinaryConfigured: false, deviceToken: "t", cloudUrl: "" })).toBe("none");
  });
});

describe("proofMessage", () => {
  it("names the actual problem in Arabic, never a spinner", () => {
    expect(proofMessage("offline")).toContain("مفيش اتصال بالإنترنت");
    expect(proofMessage("missing")).toContain("مفيش صورة إيصال");
    expect(proofMessage("unauthorized")).toContain("مش مسجّل");
    expect(proofMessage("unconfigured")).toContain("مش متظبط");
  });
});
