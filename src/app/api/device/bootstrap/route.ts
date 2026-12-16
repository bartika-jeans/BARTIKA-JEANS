import { NextRequest, NextResponse } from "next/server";
import { deviceTokenValid } from "@/lib/device-auth";

export const dynamic = "force-dynamic";

// First-run snapshot for a public device build that carries no shop data.
// Token protected: the file on GitHub has no shop data, and this endpoint is what
// hands the laptop its catalog, customers and settings after install.

const TABLES = [
  "profiles", "store_settings", "suppliers", "shipping_companies", "shipping_zones",
  "customers", "products", "product_variants", "product_costs", "inventory",
  "invoice_number_blocks", "cash_sessions",
  "online_orders", "online_order_items", "online_order_payments",
  "sales", "sale_items", "payments", "expenses",
];

// Never ship auth material or internal counters that mean nothing on the laptop.
const COLUMNS: Record<string, string> = {
  profiles: "id,full_name,role,is_active,max_discount_percent,created_at",
};

export async function GET(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json({ error: "server not configured" }, { status: 500 });
  }

  const sent = request.headers.get("x-device-token") || "";
  if (!(await deviceTokenValid(sent, url, serviceKey))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const out: Record<string, unknown[]> = {};
  for (const table of TABLES) {
    const select = COLUMNS[table] || "*";
    let res: Response;
    try {
      res = await fetch(`${url}/rest/v1/${table}?select=${encodeURIComponent(select)}&limit=20000`, {
        headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` },
        signal: AbortSignal.timeout(20000),
      });
    } catch (e) {
      return NextResponse.json({ error: `cloud unreachable: ${e instanceof Error ? e.message : String(e)}` }, { status: 502 });
    }
    if (!res.ok) {
      // A table the deployment does not have yet is not a failure: skip it.
      const text = await res.text().catch(() => "");
      if (res.status === 404 || text.includes("does not exist")) continue;
      return NextResponse.json({ error: `${table}: ${res.status} ${text.slice(0, 160)}` }, { status: 502 });
    }
    out[table] = await res.json();
  }

  // Account emails only (never password hashes): the laptop needs the email to recognise
  // the owner, and checks the password against Supabase before it can sign in locally.
  // A snapshot without the actual cloud Auth user would create an unusable fallback account,
  // so fail the bootstrap rather than silently installing a fake admin identity.
  let authResponse: Response;
  try {
    authResponse = await fetch(`${url}/auth/v1/admin/users?per_page=200`, {
      headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` },
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    return NextResponse.json(
      { error: `cloud auth unavailable: ${error instanceof Error ? error.message : String(error)}` },
      { status: 502 },
    );
  }
  if (!authResponse.ok) {
    const detail = (await authResponse.text().catch(() => "")).slice(0, 180);
    return NextResponse.json({ error: `cloud auth users: ${authResponse.status} ${detail}` }, { status: 502 });
  }

  const authPayload = (await authResponse.json()) as { users?: { id: string; email?: string }[] };
  const authUsers = (authPayload.users || [])
    .filter((user) => Boolean(user.id && user.email))
    .map((user) => ({ id: user.id, email: user.email || "" }));
  const activeAdminIds = new Set(
    (out.profiles || [])
      .filter((profile) => {
        const p = profile as { id?: string; role?: string; is_active?: boolean };
        return p.role === "admin" && p.is_active === true && Boolean(p.id);
      })
      .map((profile) => (profile as { id: string }).id),
  );
  if (!authUsers.length || !authUsers.some((user) => activeAdminIds.has(user.id))) {
    return NextResponse.json(
      { error: "cloud snapshot has no matching active admin Auth account; refusing to create a local fallback identity" },
      { status: 502 },
    );
  }
  out.auth_users = authUsers;

  return NextResponse.json(out);
}
