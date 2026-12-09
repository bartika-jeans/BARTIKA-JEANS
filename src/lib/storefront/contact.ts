/**
 * The shop's own WhatsApp line, as the owner typed it in Settings.
 * Nothing is invented here: an empty field means no button at all.
 */
import { createClient } from "@/lib/supabase/server";
export async function loadWhatsappUrl(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("store_settings").select("whatsapp_url").limit(1).maybeSingle();
  const url = (data as { whatsapp_url?: string | null } | null)?.whatsapp_url;
  return url && url.trim() ? url.trim() : null;
}

import { normalizeWhatsappNumber } from "./whatsapp";

export { normalizeWhatsappNumber, productAskLink } from "./whatsapp";

export async function loadWhatsappNumber(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("store_settings")
    .select("whatsapp_number,phone")
    .limit(1)
    .maybeSingle();
  const row = data as { whatsapp_number?: string | null; phone?: string | null } | null;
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
