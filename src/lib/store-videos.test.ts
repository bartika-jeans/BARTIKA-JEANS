import { describe, expect, it } from "vitest";
import { checkVideoFile, cleanVideoTitle, videoPosterUrl, videoUrl, VIDEO_MAX_BYTES } from "./store-videos";

describe("store video rules", () => {
  it("accepts mp4, webm and mov", () => {
    expect(checkVideoFile({ name: "clip.mp4", size: 1024 }).ok).toBe(true);
    expect(checkVideoFile({ name: "CLIP.WEBM", size: 1024 }).ok).toBe(true);
    expect(checkVideoFile({ name: "clip.mov", size: 1024 }).ok).toBe(true);
  });

  it("refuses any other format with an Arabic message", () => {
    const bad = checkVideoFile({ name: "clip.avi", size: 1024 });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain("MP4");
  });

  it("refuses an empty file and one over the limit", () => {
    expect(checkVideoFile({ name: "clip.mp4", size: 0 }).ok).toBe(false);
    const big = checkVideoFile({ name: "clip.mp4", size: VIDEO_MAX_BYTES + 1 });
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.error).toContain("٢٠٠");
  });

  it("trims and bounds titles", () => {
    expect(cleanVideoTitle("  تشكيلة  الصيف  ")).toEqual({ ok: true, title: "تشكيلة الصيف" });
    expect(cleanVideoTitle("   ").ok).toBe(false);
    expect(cleanVideoTitle("x".repeat(121)).ok).toBe(false);
  });

  it("builds delivery and poster URLs from the public id only", () => {
    expect(videoUrl("shop", "bartika-jeans/videos/a")).toBe("https://res.cloudinary.com/shop/video/upload/bartika-jeans/videos/a");
    expect(videoPosterUrl("shop", "bartika-jeans/videos/a")).toContain("so_1");
  });

  it("accepts the names a phone hands over, with the format as the type or a leading word", () => {
    expect(checkVideoFile({ name: "mp4.1000080043", size: 5_000_000, type: "video/mp4" })).toMatchObject({ ok: true });
    expect(checkVideoFile({ name: "mp4.1000080043", size: 5_000_000, type: "" })).toMatchObject({ ok: true });
    expect(checkVideoFile({ name: "VID_20261209.mp4", size: 5_000_000, type: "" })).toMatchObject({ ok: true });
    expect(checkVideoFile({ name: "4-mp4.1000080043", size: 5_000_000, type: "" })).toMatchObject({ ok: true });
    expect(checkVideoFile({ name: "clip.unknown", size: 5_000_000, type: "video/mp4" })).toMatchObject({ ok: true });
    expect(checkVideoFile({ name: "clip.pdf", size: 5_000_000, type: "application/pdf" })).toMatchObject({ ok: false });
  });
});
