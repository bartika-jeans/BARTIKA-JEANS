// The shop's own pages, and the way to its door. Pure helpers: the storefront header, footer and
// product page all render from these, so one place decides what is a valid link and what is not.

export type PublicSettings = {
  address?: string | null;
  whatsapp_number?: string | null;
  whatsapp_url?: string | null;
  facebook_url?: string | null;
  instagram_url?: string | null;
  tiktok_url?: string | null;
  youtube_url?: string | null;
  telegram_url?: string | null;
  x_url?: string | null;
  maps_url?: string | null;
  maps_lat?: number | string | null;
  maps_lng?: number | string | null;
};

export type SocialPlatform = {
  key: keyof PublicSettings;
  label: string;
  /** Hosts that belong to this platform; anything else is not treated as that platform's page. */
  hosts: string[];
};

export const SOCIAL_PLATFORMS: SocialPlatform[] = [
  { key: "facebook_url", label: "فيسبوك", hosts: ["facebook.com", "fb.com", "m.facebook.com"] },
  { key: "instagram_url", label: "إنستجرام", hosts: ["instagram.com"] },
  { key: "tiktok_url", label: "تيك توك", hosts: ["tiktok.com"] },
  { key: "youtube_url", label: "يوتيوب", hosts: ["youtube.com", "youtu.be", "m.youtube.com"] },
  { key: "telegram_url", label: "تليجرام", hosts: ["t.me", "telegram.me", "telegram.dog"] },
  { key: "x_url", label: "إكس", hosts: ["x.com", "twitter.com", "mobile.twitter.com"] },
];

function hostOf(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** A link only counts when it is http(s) and on the platform's own domain. */
export function isValidPlatformUrl(platform: SocialPlatform, url: string | null | undefined): boolean {
  if (!url || !url.trim()) return false;
  const host = hostOf(url);
  if (!host) return false;
  return platform.hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

export type SocialLink = { key: string; label: string; href: string };

/** Only the platforms he filled with a link that really belongs to that platform. */
export function socialLinks(settings: PublicSettings | null): SocialLink[] {
  if (!settings) return [];
  return SOCIAL_PLATFORMS.flatMap((platform) => {
    const value = settings[platform.key];
    if (typeof value !== "string" || !isValidPlatformUrl(platform, value)) return [];
    return [{ key: String(platform.key), label: platform.label, href: value.trim() }];
  });
}

/**
 * A saved Maps link wins, verbatim. Otherwise coordinates, if saved. Otherwise the address, but only
 * when it is specific enough to land on a street: a bare district name would open a search that sends
 * customers somewhere else, so in that case there is no button at all.
 */
export function mapsHref(settings: PublicSettings | null): string | null {
  if (!settings) return null;
  const saved = typeof settings.maps_url === "string" ? settings.maps_url.trim() : "";
  if (saved) {
    const host = hostOf(saved);
    const ok =
      host === "maps.app.goo.gl" ||
      host === "goo.gl" ||
      host === "maps.google.com" ||
      host === "google.com" ||
      host === "www.google.com" ||
      (host?.startsWith("google.") ?? false);
    return ok ? saved : null;
  }
  const lat = Number(settings.maps_lat);
  const lng = Number(settings.maps_lng);
  if (Number.isFinite(lat) && Number.isFinite(lng) && settings.maps_lat !== null && settings.maps_lng !== null && (lat !== 0 || lng !== 0)) {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
  const address = typeof settings.address === "string" ? settings.address.trim() : "";
  const parts = address.split(/[،,]/).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 3) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}
