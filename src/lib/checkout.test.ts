import { describe, expect, it } from "vitest";
import {
  computeDeposit,
  depositStatusLabel,
  googleMapsLink,
  hasLocation,
  normalizeDeliveryLocation,
  parseCoordinate,
  parseLocationUrl,
} from "./checkout";

describe("computeDeposit", () => {
  it("returns a rounded percentage of the total", () => {
    expect(computeDeposit(1000, 20)).toBe(200);
    expect(computeDeposit(349.99, 15)).toBe(52.5);
    expect(computeDeposit(0.05, 50)).toBe(0.03);
  });

  it("applies the minimum deposit without ever exceeding the total", () => {
    expect(computeDeposit(600, 20, 200)).toBe(200); // 20% = 120, floor 200 wins
    expect(computeDeposit(2000, 20, 200)).toBe(400); // percentage is above the floor
    expect(computeDeposit(150, 20, 200)).toBe(150); // a small order never asks for more than it costs
    expect(computeDeposit(600, 20, 0)).toBe(120); // no floor keeps the plain percentage
  });

  it("returns 0 when the percentage is 0 or negative", () => {
    expect(computeDeposit(500, 0)).toBe(0);
    expect(computeDeposit(500, -10)).toBe(0);
  });

  it("returns 0 for an empty or invalid total", () => {
    expect(computeDeposit(0, 25)).toBe(0);
    expect(computeDeposit(Number.NaN, 25)).toBe(0);
  });

  it("never exceeds the total", () => {
    expect(computeDeposit(300, 100)).toBe(300);
    expect(computeDeposit(300, 400)).toBe(300);
  });
});

describe("parseCoordinate", () => {
  it("accepts a valid latitude and longitude", () => {
    expect(parseCoordinate("31.2001234", 90)).toBe(31.200123);
    expect(parseCoordinate("-179.5", 180)).toBe(-179.5);
  });

  it("rejects empty, non numeric and out-of-range values", () => {
    expect(parseCoordinate("", 90)).toBeNull();
    expect(parseCoordinate("abc", 90)).toBeNull();
    expect(parseCoordinate("91", 90)).toBeNull();
    expect(parseCoordinate("181", 180)).toBeNull();
  });
});

describe("parseLocationUrl", () => {
  it("keeps an https maps link", () => {
    expect(parseLocationUrl(" https://maps.app.goo.gl/abc ")).toBe("https://maps.app.goo.gl/abc");
  });

  it("rejects http, javascript and overlong links", () => {
    expect(parseLocationUrl("http://maps.app.goo.gl/abc")).toBeNull();
    expect(parseLocationUrl("javascript:alert(1)")).toBeNull();
    expect(parseLocationUrl("https://x.co/" + "a".repeat(400))).toBeNull();
  });
});

describe("normalizeDeliveryLocation", () => {
  it("builds a maps link from a device location", () => {
    expect(normalizeDeliveryLocation("31.2", "29.9", "")).toEqual({
      lat: 31.2,
      lng: 29.9,
      url: googleMapsLink(31.2, 29.9),
    });
  });

  it("keeps a pasted link when there is no device location", () => {
    expect(normalizeDeliveryLocation("", "", "https://maps.app.goo.gl/abc")).toEqual({
      lat: null,
      lng: null,
      url: "https://maps.app.goo.gl/abc",
    });
  });

  it("prefers the pasted link over the generated one", () => {
    expect(normalizeDeliveryLocation("31.2", "29.9", "https://maps.app.goo.gl/abc").url).toBe(
      "https://maps.app.goo.gl/abc",
    );
  });

  it("returns an empty location when nothing usable was given", () => {
    const empty = normalizeDeliveryLocation("", "", "not a link");
    expect(empty).toEqual({ lat: null, lng: null, url: null });
    expect(hasLocation(empty)).toBe(false);
  });

  it("ignores a half coordinate pair", () => {
    expect(normalizeDeliveryLocation("31.2", "", "")).toEqual({ lat: null, lng: null, url: null });
  });
});

describe("depositStatusLabel", () => {
  it("maps every stored status", () => {
    expect(depositStatusLabel("none")).toBe("لا يوجد عربون");
    expect(depositStatusLabel("waiting")).toBe("بانتظار تحويل العربون");
    expect(depositStatusLabel("submitted")).toContain("بانتظار التأكيد");
    expect(depositStatusLabel("confirmed")).toBe("تم تأكيد العربون");
  });
});
