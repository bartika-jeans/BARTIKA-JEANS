/**
 * The shop's own WhatsApp line, as the owner typed it in Settings.
 * Nothing is invented here: an empty field means no button at all.
 */
import { createClient } from "@/lib/supabase/server";
/**
 * The storefront reads its settings through get_public_store_settings, never the table: the table is
 * closed to the anon role, so a direct select returns nothing on the live site.
 */
export async function loadPublicSettings(): Promise<{ whatsapp_url?: string | null; whatsapp_number?: string | null; phone?: string | null } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_public_store_settings");
  if (error) return null;
  const row = Array.isArray(data) ? data[0] : data;
  return (row as { whatsapp_url?: string | null; whatsapp_number?: string | null; phone?: string | null } | null) ?? null;
}

export async function loadWhatsappUrl(): Promise<string | null> {
  const row = await loadPublicSettings();
  const url = row?.whatsapp_url;
  return url && url.trim() ? url.trim() : null;
}

import { normalizeWhatsappNumber } from "./whatsapp";

export { normalizeWhatsappNumber, productAskLink } from "./whatsapp";

export async function loadWhatsappNumber(): Promise<string | null> {
  const row = await loadPublicSettings();
  return normalizeWhatsappNumber(row?.whatsapp_number) || normalizeWhatsappNumber(row?.phone);
}

/**
 * wa.me links get the message filled in; any other configured link (a chat link, a page)
 * is used exactly as the owner saved it, because appending text to it could break it.
 */
export function whatsappOrderLink(url: string | null, text: string): string | null {
  if (!url) return null;
  const match = url.match(/^https?:\/\/(?:wa\.me|api\.whatsapp\.com\/send)\/(?:\?phone=)?(\d+)/i);
  if (!match) return url;
  return `https://wa.me/${match[1]}?text=${encodeURIComponent(text)}`;
}
