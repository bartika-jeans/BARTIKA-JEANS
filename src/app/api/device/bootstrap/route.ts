import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

export const dynamic = "force-dynamic";

// First-run snapshot for a public device build that carries no shop data.
// Token protected: the file on GitHub has no shop data, and this endpoint is what
// hands the laptop its catalog, customers and settings after install.

const TABLES = [
  "profiles", "store_settings", "suppliers", "shipping_companies", "shipping_zones",
  "customers", "products", "product_variants", "product_costs", "inventory",
  "invoice_number_blocks", "cash_sessions", "sales", "sale_items", "payments", "expenses",
];

// Never ship auth material or internal counters that mean nothing on the laptop.
const COLUMNS: Record<string, string> = {
  profiles: "id,full_name,email,role,is_active,created_at",
};

function sameToken(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function GET(request: NextRequest) {
  const expected = process.env.DEVICE_SYNC_TOKEN || "";
  const sent = request.headers.get("x-device-token") || "";
  if (!expected || !sameToken(sent, expected)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json({ error: "server not configured" }, { status: 500 });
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

  return NextResponse.json(out);
}
