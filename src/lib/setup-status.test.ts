import { describe, expect, it } from "vitest";
import { setupFlags } from "./setup-status";

describe("setupFlags", () => {
  it("starts with everything open on an empty shop", () => {
    expect(setupFlags({ settings: null, stockRows: 0, devices: 0 })).toEqual({
      branch: false,
      storeSettings: false,
      openingStock: false,
      device: false,
    });
  });

  it("accepts a branch written as an address or as map coordinates", () => {
    expect(setupFlags({ settings: { address: "شارع ١" }, stockRows: 1, devices: 1 }).branch).toBe(true);
    expect(setupFlags({ settings: { maps_lat: 31.19, maps_lng: 29.91 }, stockRows: 1, devices: 1 }).branch).toBe(true);
  });

  it("wants a name in both languages and a phone for the identity step", () => {
    const base = { address: "شارع ١" };
    expect(setupFlags({ settings: { ...base, store_name: "BARTIKA", store_name_ar: "برتيكا" }, stockRows: 0, devices: 0 }).storeSettings).toBe(false);
    expect(
      setupFlags({ settings: { ...base, store_name: "BARTIKA", store_name_ar: "برتيكا", phone: "0100" }, stockRows: 0, devices: 0 })
        .storeSettings,
    ).toBe(true);
  });

  it("counts stock and devices from their row counts", () => {
    const flags = setupFlags({ settings: { address: "x" }, stockRows: 3, devices: 1 });
    expect(flags.openingStock).toBe(true);
    expect(flags.device).toBe(true);
  });
});
