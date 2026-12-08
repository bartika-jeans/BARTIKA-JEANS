import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { cairoDayRange, cairoToday } from "@/lib/day-range";

export const dynamic = "force-dynamic";

type ReportJson = Record<string, unknown>;

function pick(raw: ReportJson | null) {
  const value = (raw || {}) as Record<string, unknown>;
  const num = (key: string) => (value[key] == null ? null : Number(value[key]));
  return {
    sales_count: num("sales_count") || 0,
    sales_total: num("sales_total") || 0,
    paid_total: num("paid_total") || 0,
    due_total: num("due_total") || 0,
    discount_total: num("discount_total") || 0,
    net_profit: num("net_profit"),
  };
}

/**
 * A small server-side report snapshot the device keeps so the offline admin page can show real
 * server numbers with an "as of" time, instead of only what the device itself recorded.
 */
export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("is_active,role")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile?.is_active || (profile.role !== "admin" && profile.role !== "seller")) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const today = cairoToday();
  const todayRange = cairoDayRange(today);
  const weekFrom = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const now = new Date().toISOString();

  const [todayReport, weekReport, lowStock] = await Promise.all([
    supabase.rpc("get_financial_report", { p_from: todayRange.from, p_to: todayRange.to }),
    supabase.rpc("get_financial_report", { p_from: weekFrom, p_to: now }),
    supabase.from("inventory").select("quantity,reserved_quantity,product_variants(product_id)").limit(5000),
  ]);

  // Models whose total available across all sizes is 1 or 2 (same rule as the inventory page card).
  const totals = new Map<string, number>();
  for (const row of lowStock.data || []) {
    const v = Array.isArray(row.product_variants) ? row.product_variants[0] : row.product_variants;
    const key = v?.product_id;
    if (!key) continue;
    totals.set(key, (totals.get(key) || 0) + Math.max(0, Number(row.quantity || 0) - Number(row.reserved_quantity || 0)));
  }
  const lowModels = Array.from(totals.values()).filter((t) => t > 0 && t <= 2).length;

  return NextResponse.json({
    generated_at: now,
    day: today,
    today: pick((todayReport.data as ReportJson) || null),
    week: pick((weekReport.data as ReportJson) || null),
    low_stock_count: lowModels,
  });
}
