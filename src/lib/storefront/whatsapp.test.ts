import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeWhatsappNumber, productAskLink } from "./whatsapp";

describe("the WhatsApp number a customer's tap uses", () => {
  it("turns the way the owner types it into international digits", () => {
    expect(normalizeWhatsappNumber("01133238551")).toBe("201133238551");
    expect(normalizeWhatsappNumber("+20 11 3323 8551")).toBe("201133238551");
    expect(normalizeWhatsappNumber("00201133238551")).toBe("201133238551");
    expect(normalizeWhatsappNumber("201133238551")).toBe("201133238551");
    expect(normalizeWhatsappNumber("")).toBeNull();
    expect(normalizeWhatsappNumber(null)).toBeNull();
    expect(normalizeWhatsappNumber("  ")).toBeNull();
  });

  it("writes the product and its link into the message, and no guessed variant", () => {
    const link = productAskLink("01133238551", "جينز برتيكا", "https://bartika-jeans.vercel.app/shop/p/BJ-1");
    expect(link).toBe(
      "https://wa.me/201133238551?text=" +
        encodeURIComponent("عايز أسأل عن جينز برتيكا\nhttps://bartika-jeans.vercel.app/shop/p/BJ-1"),
    );
    expect(decodeURIComponent(link!.split("?text=")[1])).not.toMatch(/مقاس|لون|size|color/i);
  });

  it("never writes a double slash into the link the customer sees", () => {
    const base = "https://bartika-jeans.vercel.app/";
    const link = productAskLink("01133238551", "جينز", `${base.replace(/\/+$/, "")}/shop/p/BJ-1`);
    expect(decodeURIComponent(link!.split("?text=")[1])).toContain("https://bartika-jeans.vercel.app/shop/p/BJ-1");
    expect(decodeURIComponent(link!.split("?text=")[1])).not.toContain("app//shop");
  });

  it("has no button when the shop has no number, instead of inventing one", () => {
    expect(productAskLink(null, "جينز برتيكا", "https://example.test/p/1")).toBeNull();
  });
});

describe("where the button lives in the storefront", () => {
  const grid = readFileSync("src/app/shop/catalog/shop-grid.tsx", "utf8");
  const productPage = readFileSync("src/app/shop/p/[sku]/page.tsx", "utf8");

  it("sits on every catalog card and is a link of its own, not nested inside the card link", () => {
    expect(grid).toContain("productAskLink(whatsappNumber");
    expect(grid).toContain('target="_blank"');
    // The card's own link closes before the WhatsApp link starts, so neither swallows the other.
    const cardLinkClose = grid.indexOf("</Link>");
    const askAnchor = grid.indexOf('href={ask}');
    expect(cardLinkClose).toBeGreaterThan(0);
    expect(askAnchor).toBeGreaterThan(cardLinkClose);
  });

  it("keeps the product page button on the product, not on a guessed size", () => {
    expect(productPage).toContain("productAskLink(await loadWhatsappNumber()");
    expect(productPage).not.toMatch(/مقاس \$\{sizes\[0\]\}/);
  });
});
