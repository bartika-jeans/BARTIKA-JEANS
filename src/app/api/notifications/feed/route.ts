import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

type FeedItem = {
  id: string;
  kind: "order" | "deposit";
  orderId: string;
  orderNumber: number;
  title: string;
  body: string;
  at: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function parseSince(raw: string | null) {
  const fallback = new Date(Date.now() - DAY_MS);
  if (!raw) return fallback;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return fallback;
  if (parsed.getTime() < Date.now() - 30 * DAY_MS) return new Date(Date.now() - 30 * DAY_MS);
  return parsed;
}

const money = (value: number) => new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(value);

/**
 * Small polled feed for the admin bell: new online orders and new transfer receipts since a
 * device-local timestamp. Read-only, admin/manager only, never exposes customer data to the store.
 */
export async function GET(request: Request) {
  const { user, profile, supabase } = await getSessionContext();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }
  if (profile.role !== "admin" && profile.role !== "manager") {
    return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
  }

  const since = parseSince(new URL(request.url).searchParams.get("since"));
  const sinceIso = since.toISOString();

  const [ordersResult, depositsResult] = await Promise.all([
    supabase
      .from("online_orders")
      .select("id,order_number,customer_name,customer_phone,total,created_at,online_order_items(out_of_stock)")
      .gt("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("online_orders")
      .select("id,order_number,customer_name,deposit_declared,deposit_submitted_at")
      .gt("deposit_submitted_at", sinceIso)
      .order("deposit_submitted_at", { ascending: false })
      .limit(20),
  ]);

  if (ordersResult.error || depositsResult.error) {
    return NextResponse.json(
      { error: ordersResult.error?.message || depositsResult.error?.message || "تعذر تحميل التنبيهات" },
      { status: 500 },
    );
  }

  const items: FeedItem[] = [];
  for (const order of ordersResult.data || []) {
    const shortOfStock = (order.online_order_items || []).some((item) => item.out_of_stock);
    items.push({
      id: "order:" + order.id,
      kind: "order",
      orderId: order.id,
      orderNumber: Number(order.order_number),
      title: (shortOfStock ? "طلب جديد فيه مقاس غير متوفر #" : "طلب جديد #") + order.order_number,
      body: `${order.customer_name} · ${order.customer_phone} · ${money(Number(order.total))} ج.م`,
      at: order.created_at,
    });
  }
  for (const order of depositsResult.data || []) {
    const at = order.deposit_submitted_at || sinceIso;
    items.push({
      id: "deposit:" + order.id + ":" + at,
      kind: "deposit",
      orderId: order.id,
      orderNumber: Number(order.order_number),
      title: "إثبات تحويل جديد #" + order.order_number,
      body: `${order.customer_name} · أعلن تحويل ${money(Number(order.deposit_declared || 0))} ج.م`,
      at,
    });
  }
  items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  return NextResponse.json({ since: sinceIso, latestAt: items[0]?.at || sinceIso, items });
}
