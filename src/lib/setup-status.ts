/**
 * The first-run checklist on the admin home. Each line answers one question the owner would
 * otherwise ask by phone: is the branch written down, is the shop identity set, is there stock on
 * the shelves, and is a till enrolled. Pure so the rules are testable, and so the card disappears
 * exactly when every answer is yes.
 */
export type SetupSettings = {
  store_name?: string | null;
  store_name_ar?: string | null;
  phone?: string | null;
  address?: string | null;
  whatsapp_number?: string | null;
  maps_url?: string | null;
  maps_lat?: number | null;
  maps_lng?: number | null;
};

export type SetupFlags = {
  branch: boolean;
  storeSettings: boolean;
  openingStock: boolean;
  device: boolean;
};

const filled = (value: unknown) => (typeof value === "string" ? value.trim().length > 0 : value !== null && value !== undefined);

export function setupFlags(input: { settings: SetupSettings | null; stockRows: number; devices: number }): SetupFlags {
  const settings = input.settings || {};
  return {
    branch: filled(settings.address) || (settings.maps_lat != null && settings.maps_lng != null) || filled(settings.maps_url),
    storeSettings:
      filled(settings.store_name) && filled(settings.store_name_ar) && (filled(settings.phone) || filled(settings.whatsapp_number)),
    openingStock: input.stockRows > 0,
    device: input.devices > 0,
  };
}

/** device_registrations is newer than the generated database types, so its one call is typed here. */
export type DeviceCountDb = {
  from(table: "device_registrations"): {
    select(columns: string, options: { count: "exact"; head: true }): PromiseLike<{
      count: number | null;
      error: { message: string } | null;
    }>;
  };
};

export async function countDevices(db: DeviceCountDb): Promise<number> {
  const { count } = await db.from("device_registrations").select("id", { count: "exact", head: true });
  return count || 0;
}
