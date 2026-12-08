import { describe, expect, it } from "vitest";
import { tableFromError } from "./backup-runs";

describe("backup ledger", () => {
  // buildBackupJson prefixes the table it could not read. The ledger stores that name, which is
  // how a failed backup says which table stopped it instead of "something went wrong".
  it("reads the failing table out of the export error", () => {
    expect(tableFromError("device_registrations: permission denied for table device_registrations")).toBe(
      "device_registrations",
    );
    expect(tableFromError("loyalty_entries: relation does not exist")).toBe("loyalty_entries");
  });

  it("returns nothing rather than a wrong name", () => {
    expect(tableFromError("انتهت المهلة")).toBeNull();
    expect(tableFromError("")).toBeNull();
  });
});
