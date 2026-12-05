import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

export const dynamic = "force-dynamic";

// Device -> cloud sync endpoint. The laptop queues every write locally and posts it
// here when a connection appears. Idempotency comes from the row's own uuid: parents
// are written before children and every insert ignores a duplicate primary key, so a
// replayed batch cannot create a second invoice, payment or sale line.

type Entity =
  | "cash_sessions" | "customers" | "products" | "product_variants"
  | "sales" | "sale_items" | "payments" | "expenses" | "stock_delta";

const ORDER: Entity[] = [
  "cash_sessions", "customers", "products", "product_variants",
  "sales", "sale_items", "payments", "expenses",
];

const PRIORITY: Entity[] = [...ORDER, "stock_delta"];

// Rows that are append-only in the shop's books: never overwritten, only inserted once.
const APPEND_ONLY = new Set<Entity>(["sales", "sale_items", "payments", "expenses"]);

const COLUMNS: Record<Entity, string[]> = {
  cash_sessions: ["id", "seller_id", "opening_cash", "expected_cash", "counted_cash", "variance", "status", "opened_at", "closed_at"],
  customers: ["id", "name", "phone", "created_at", "email", "address", "notes", "updated_at", "location_url"],
  products: ["id", "name", "sku", "category", "sale_price", "is_active", "created_at", "updated_at", "image_url", "image_public_id", "name_en", "description_en", "description"],
  product_variants: ["id", "product_id", "barcode", "size", "color", "created_at", "availability"],
  sales: ["id", "invoice_number", "idempotency_key", "seller_id", "customer_id", "subtotal", "discount_percent", "discount_amount", "total", "paid", "due", "status", "created_at", "cash_session_id", "source_online_order_id", "shipping_amount", "offline_ref"],
  sale_items: ["id", "sale_id", "variant_id", "product_name_snapshot", "barcode_snapshot", "quantity", "unit_price", "line_total", "discount_amount"],
  payments: ["id", "sale_id", "method", "amount", "reference", "created_at", "cash_session_id", "idempotency_key"],
  expenses: ["id", "category", "description", "amount", "payment_method", "created_by", "created_at", "cash_session_id"],
  stock_delta: [],
};

type Item = { seq: number; entity: Entity; entity_id?: string; op?: string; payload?: Record<string, unknown> };

function sameToken(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function pick(entity: Entity, payload: Record<string, unknown> | undefined) {
  if (!payload) return null;
  const row: Record<string, unknown> = {};
  for (const col of COLUMNS[entity]) if (payload[col] !== undefined) row[col] = payload[col];
  return typeof row.id === "string" && row.id ? row : null;
}

export async function GET() {
  return NextResponse.json({ ok: true, endpoint: "device-sync" });
}

export async function POST(request: NextRequest) {
  const expected = process.env.DEVICE_SYNC_TOKEN || "";
  const sent = request.headers.get("x-device-token") || "";
  if (!expected || !sameToken(sent, expected)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json({ error: "server not configured for device sync" }, { status: 500 });
  }

  let body: { batch?: Item[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }
  const batch = Array.isArray(body.batch) ? body.batch.slice(0, 200) : [];
  const items = batch
    .filter((item) => COLUMNS[item.entity] || item.entity === "stock_delta")
    .sort((a, b) => PRIORITY.indexOf(a.entity) - PRIORITY.indexOf(b.entity) || Number(a.seq) - Number(b.seq));

  const applied: number[] = [];
  const errors: { seq: number; message: string }[] = [];

  for (const item of items) {
    if (item.entity === "stock_delta") {
      const d = (item.payload || {}) as { variant_id?: string; delta?: number; key?: string };
      if (!d.variant_id || typeof d.delta !== "number" || !d.key) {
        errors.push({ seq: Number(item.seq), message: "stock delta missing fields" });
        continue;
      }
      let dr: Response;
      try {
        dr = await fetch(`${url}/rest/v1/rpc/apply_device_stock_delta`, {
          method: "POST",
          headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, "content-type": "application/json" },
          body: JSON.stringify({ p_variant_id: d.variant_id, p_delta: d.delta, p_key: d.key }),
          signal: AbortSignal.timeout(15000),
        });
      } catch (e) {
        errors.push({ seq: Number(item.seq), message: `cloud unreachable: ${e instanceof Error ? e.message : String(e)}` });
        continue;
      }
      if (dr.ok) applied.push(Number(item.seq));
      else errors.push({ seq: Number(item.seq), message: `${dr.status} ${(await dr.text()).slice(0, 200)}` });
      continue;
    }

    const row = pick(item.entity, item.payload);
    if (!row) {
      errors.push({ seq: Number(item.seq), message: `row has no id (${item.entity})` });
      continue;
    }
    // Sales carry the laptop invoice number and that column is GENERATED ALWAYS, so a
    // plain insert cannot set it: sales go through the apply_device_sale function.
    const isSale = item.entity === "sales";
    const target = isSale ? `${url}/rest/v1/rpc/apply_device_sale` : `${url}/rest/v1/${item.entity}`;
    const resolution = APPEND_ONLY.has(item.entity) ? "ignore-duplicates" : "merge-duplicates";
    let res: Response;
    try {
      res = await fetch(target, {
        method: "POST",
        headers: {
          apikey: serviceKey,
          authorization: `Bearer ${serviceKey}`,
          "content-type": "application/json",
          prefer: `resolution=${resolution},return=minimal`,
        },
        body: JSON.stringify(isSale ? { p_row: row } : row),
        signal: AbortSignal.timeout(15000),
      });
    } catch (e) {
      errors.push({ seq: Number(item.seq), message: `cloud unreachable: ${e instanceof Error ? e.message : String(e)}` });
      continue;
    }
    if (res.ok) {
      applied.push(Number(item.seq));
    } else {
      const text = await res.text().catch(() => "");
      errors.push({ seq: Number(item.seq), message: `${res.status} ${text.slice(0, 240)}` });
    }
  }

  return NextResponse.json({ applied, errors });
}
