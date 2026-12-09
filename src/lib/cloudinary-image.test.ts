import { describe, expect, it } from "vitest";
import { sizedImage } from "./cloudinary-image";

const base = "https://res.cloudinary.com/vqohgnxn/image/upload/v1796836266/bartika-jeans/products/abc.png";

describe("sizedImage", () => {
  it("inserts a delivery transform after /image/upload/", () => {
    expect(sizedImage(base, 600)).toBe(
      "https://res.cloudinary.com/vqohgnxn/image/upload/f_auto,q_auto,c_limit,w_600/v1796836266/bartika-jeans/products/abc.png",
    );
  });

  it("rounds the width and never goes below 1", () => {
    expect(sizedImage(base, 160.4)).toContain("w_160");
    expect(sizedImage(base, 0)).toContain("w_1");
  });

  it("leaves an already transformed URL alone", () => {
    const transformed = "https://res.cloudinary.com/vqohgnxn/image/upload/f_auto,q_auto,w_400/v1/x/abc.png";
    expect(sizedImage(transformed, 600)).toBe(transformed);
  });

  it("leaves non-Cloudinary URLs and empty values alone", () => {
    expect(sizedImage("https://example.com/a.png", 600)).toBe("https://example.com/a.png");
    expect(sizedImage("", 600)).toBe("");
    expect(sizedImage(null, 600)).toBe("");
  });
});
