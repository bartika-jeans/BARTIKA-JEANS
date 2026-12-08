import { createClient } from "@/lib/supabase/server";

export type StoreVideo = {
  id: string;
  title: string;
  videoUrl: string;
  posterUrl: string | null;
  productId: string | null;
};

/**
 * Visible videos for the storefront: the home section when no product is given, or one product's
 * videos. A failed read returns an empty list rather than throwing, because a broken video must
 * never take the store page down with it.
 */
export async function loadVideos(productId?: string | null): Promise<StoreVideo[]> {
  try {
    const supabase = await createClient();
    let query = supabase
      .from("store_videos")
      .select("id,title,video_url,poster_url,product_id")
      .eq("is_visible", true)
      .order("position", { ascending: true });
    query = productId ? query.eq("product_id", productId) : query.is("product_id", null);
    const { data, error } = await query;
    if (error || !data) return [];
    return data.map((row) => ({
      id: row.id,
      title: row.title,
      videoUrl: row.video_url,
      posterUrl: row.poster_url,
      productId: row.product_id,
    }));
  } catch {
    return [];
  }
}
