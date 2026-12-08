import { describe, expect, it } from "vitest";
import { buildSettingsPatch } from "./settings-patch";

describe("buildSettingsPatch", () => {
  it("writes only the fields the section posted", () => {
    expect(buildSettingsPatch({ phone: "01000000000" })).toEqual({ phone: "01000000000" });
  });

  it("never writes the store names as null and skips them when not posted", () => {
    expect(buildSettingsPatch({ store_name: "BARTIKA JEANS" })).toEqual({ store_name: "BARTIKA JEANS" });
    expect(buildSettingsPatch({ store_name: "" })).toEqual({});
  });

  it("turns a cleared optional text field into null", () => {
    expect(buildSettingsPatch({ instagram_url: "" })).toEqual({ instagram_url: null });
  });

  it("keeps zero, which is a real value for a percentage", () => {
    expect(buildSettingsPatch({ deposit_percent: 0 })).toEqual({ deposit_percent: 0 });
  });

  it("leaves untouched sections out of the patch entirely", () => {
    const patch = buildSettingsPatch({ exchange_days: 14, quick_discount_percent: 5 });
    expect(Object.keys(patch).sort()).toEqual(["exchange_days", "quick_discount_percent"]);
  });
});
