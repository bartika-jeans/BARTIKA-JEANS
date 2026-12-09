import { describe, expect, it } from "vitest";
import { mapsHref, socialLinks } from "./social";

describe("the shop's social row", () => {
  it("keeps only filled platforms whose link is on that platform's own domain", () => {
    const links = socialLinks({
      facebook_url: "https://www.facebook.com/bartika",
      instagram_url: "https://www.instagram.com/bartika/",
      tiktok_url: "",
      youtube_url: "https://www.youtube.com/@bartika",
      telegram_url: "https://t.me/bartika",
      x_url: "https://x.com/bartika",
    });
    expect(links.map((l) => l.key)).toEqual([
      "facebook_url",
      "instagram_url",
      "youtube_url",
      "telegram_url",
      "x_url",
    ]);
    expect(links[0].href).toBe("https://www.facebook.com/bartika");
  });

  it("refuses a link that is not on the platform it is filed under", () => {
    expect(socialLinks({ facebook_url: "https://www.instagram.com/bartika" })).toEqual([]);
    expect(socialLinks({ instagram_url: "javascript:alert(1)" })).toEqual([]);
    expect(socialLinks({ tiktok_url: "not a url" })).toEqual([]);
  });

  it("shows nothing at all for an empty or missing settings row", () => {
    expect(socialLinks(null)).toEqual([]);
    expect(socialLinks({})).toEqual([]);
  });
});

describe("the Maps button", () => {
  it("uses the saved link verbatim when it is a Google Maps link", () => {
    const saved = "https://maps.app.goo.gl/2FdpPLuCwuW4zfKZ7";
    expect(mapsHref({ maps_url: saved, address: "محرم بك، شارع الحديني" })).toBe(saved);
  });

  it("shows no button when the saved link is not a Google Maps link", () => {
    // A wrong saved link is a settings mistake; showing a different destination instead would be
    // worse than showing none, so the button stays off until the link is fixed.
    expect(mapsHref({ maps_url: "https://example.com/where", address: "a، b، c" })).toBeNull();
  });

  it("prefers saved coordinates over the address", () => {
    expect(mapsHref({ maps_lat: 31.19, maps_lng: 29.91 })).toBe(
      "https://www.google.com/maps/search/?api=1&query=31.19,29.91",
    );
  });

  it("has no button when the address is too vague to land on a street", () => {
    // His saved address has two parts and no city: a search for it would send customers elsewhere.
    expect(mapsHref({ address: "محرم بك، شارع الحديني" })).toBeNull();
    expect(mapsHref({ address: "" })).toBeNull();
    expect(mapsHref(null)).toBeNull();
  });

  it("builds a search only when the address has street, district and city", () => {
    expect(mapsHref({ address: "شارع الحديني، محرم بك، الإسكندرية" })).toBe(
      "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent("شارع الحديني، محرم بك، الإسكندرية"),
    );
  });
});
