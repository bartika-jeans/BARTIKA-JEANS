/**
 * Settings save one section at a time, so the update sent to the database must contain only the
 * fields that section posted. A field that was not posted stays exactly as it is in the row.
 * Empty optional text becomes NULL (the columns allow it); the two store names are NOT NULL and
 * validated as non-empty before they get here.
 */
export type SettingsValues = Record<string, string | number | undefined>;

export type SettingsPatch = {
  store_name?: string;
  store_name_ar?: string;
  phone?: string | null;
  address?: string | null;
  facebook_url?: string | null;
  instagram_url?: string | null;
  tiktok_url?: string | null;
  youtube_url?: string | null;
  telegram_url?: string | null;
  x_url?: string | null;
  maps_url?: string | null;
  maps_lat?: number | null;
  maps_lng?: number | null;
  whatsapp_url?: string | null;
  whatsapp_number?: string | null;
  instapay_ipa?: string | null;
  instapay_url?: string | null;
  exchange_days?: number;
  quick_discount_percent?: number;
  deposit_percent?: number;
  deposit_minimum?: number;
  loyalty_points_per_100?: number;
  loyalty_point_value?: number;
};

const REQUIRED_TEXT = ["store_name", "store_name_ar"] as const;
const NULLABLE_TEXT = [
  "phone",
  "address",
  "facebook_url",
  "instagram_url",
  "tiktok_url",
  "youtube_url",
  "telegram_url",
  "x_url",
  "maps_url",
  "maps_lat",
  "maps_lng",
  "whatsapp_url",
  "whatsapp_number",
  "instapay_ipa",
  "instapay_url",
] as const;
const NUMBERS = [
  "exchange_days",
  "quick_discount_percent",
  "deposit_percent",
  "deposit_minimum",
  "loyalty_points_per_100",
  "loyalty_point_value",
] as const;

export function buildSettingsPatch(values: SettingsValues): SettingsPatch {
  const patch: SettingsPatch = {};
  const writable = patch as Record<string, string | number | null>;

  for (const key of REQUIRED_TEXT) {
    const value = values[key];
    if (value === undefined || value === "") continue;
    patch[key] = String(value);
  }
  for (const key of NULLABLE_TEXT) {
    const value = values[key];
    if (value === undefined) continue;
    writable[key] = value === "" ? null : value;
  }
  for (const key of NUMBERS) {
    const value = values[key];
    if (value === undefined) continue;
    writable[key] = value;
  }

  return patch;
}
