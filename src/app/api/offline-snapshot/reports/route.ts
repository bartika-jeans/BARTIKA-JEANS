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
    supabase.from("inventory").select("variant_id", { count: "exact", head: true }).lte("quantity", 2),
  ]);

  return NextResponse.json({
    generated_at: now,
    day: today,
    today: pick((todayReport.data as ReportJson) || null),
    week: pick((weekReport.data as ReportJson) || null),
    low_stock_count: lowStock.count || 0,
  });
}
