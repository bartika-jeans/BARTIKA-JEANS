import { describe, expect, it } from "vitest";
import { colourChoices, defaultColour, pickPhoto } from "./image-color";

const photos = [
  { url: "https://cdn/vintage.jpg", color: "VINTAGE BLUE" },
  { url: "https://cdn/light.jpg", color: "LIGHT BLUE" },
  { url: "https://cdn/black.jpg", color: null },
];

describe("pickPhoto", () => {
  it("returns the photo bound to the chosen colour", () => {
    expect(pickPhoto(photos, "LIGHT BLUE", "https://cdn/main.jpg")).toBe("https://cdn/light.jpg");
  });

  it("matches the colour regardless of case and spacing", () => {
    expect(pickPhoto(photos, "  vintage blue ", null)).toBe("https://cdn/vintage.jpg");
  });

  it("falls back to the first gallery photo when the colour has none", () => {
    expect(pickPhoto(photos, "BLACK WASHED", "https://cdn/main.jpg")).toBe("https://cdn/vintage.jpg");
  });

  it("falls back to the main image when the gallery is empty", () => {
    expect(pickPhoto([], "LIGHT BLUE", "https://cdn/main.jpg")).toBe("https://cdn/main.jpg");
    expect(pickPhoto([], null, null)).toBeNull();
  });

  it("returns the first photo when no colour is selected", () => {
    expect(pickPhoto(photos, null, "https://cdn/main.jpg")).toBe("https://cdn/vintage.jpg");
  });
});

describe("colourChoices", () => {
  it("keeps product colours and adds photo colours once", () => {
    expect(colourChoices(["LIGHT BLUE"], photos)).toEqual(["LIGHT BLUE", "VINTAGE BLUE"]);
  });

  it("drops blanks", () => {
    expect(colourChoices(["", "  "], [{ url: "x", color: null }])).toEqual([]);
  });
});

describe("defaultColour", () => {
  it("opens on the colour of the first gallery photo", () => {
    expect(defaultColour(photos, ["BLACK WASHED", "LIGHT BLUE", "VINTAGE BLUE"])).toBe("VINTAGE BLUE");
  });

  it("falls back to the first offered colour when the first photo has none", () => {
    expect(defaultColour([{ url: "x", color: null }], ["BLACK WASHED", "VINTAGE BLUE"])).toBe("BLACK WASHED");
  });

  it("returns an empty string when there is nothing to choose", () => {
    expect(defaultColour([], [])).toBe("");
  });
});
