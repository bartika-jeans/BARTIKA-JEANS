// Tables included in backups. Row access goes through Supabase RLS (admin session) or the service role (nightly job).
export const EXPORT_TABLES = [
  "store_settings",
  "products",
  "product_variants",
  "product_costs",
  "inventory",
  "stock_movements",
  "customers",
  "customer_credit_accounts",
  "suppliers",
  "purchase_invoices",
  "purchase_items",
  "supplier_payments",
  "sales",
  "sale_items",
  "sale_item_costs",
  "payments",
  "exchanges",
  "exchange_items",
  "exchange_settlements",
  "cash_sessions",
  "expenses",
  "online_orders",
  "online_order_items",
  "online_order_payments",
  "online_order_refunds",
  "shipping_companies",
  "shipping_zones",
  "stocktakes",
  "stocktake_items",
  "audit_logs",
  // Added after a review found them missing: without these a restore loses user roles, permissions and product photos.
  "profiles",
  "manager_permissions",
  "product_images",
  "invoice_number_blocks",
  "offline_operations",
  // Added after the gap register found the money tables missing: a restore without these loses
  // every customer's credit balance, every loyalty point and every registered device.
  "customer_store_credit",
  "store_credit_entries",
  "customer_loyalty",
  "loyalty_entries",
  "device_registrations",
  "seller_catalog",
  "store_videos",
  "layaway_orders",
  "layaway_items",
  "layaway_payments",
] as const;

export type Row = Record<string, unknown>;
type Query = {
  select: (columns: string) => {
    order: (column: string) => { range: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: { message: string } | null }> };
    range: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: { message: string } | null }>;
  };
};
export type Client = { from: (table: string) => Query };

const PAGE = 1000;

export async function readTable(client: Client, table: string, onSkip?: (table: string) => void): Promise<Row[]> {
  const rows: Row[] = [];
  let order = true;
  for (let from = 0; ; from += PAGE) {
    const base = client.from(table).select("*");
    let result = await (order ? base.order("id").range(from, from + PAGE - 1) : base.range(from, from + PAGE - 1));
    if (result.error && order && from === 0) {
      // Some tables have no "id" column; read them unordered.
      order = false;
      result = await client.from(table).select("*").range(from, from + PAGE - 1);
    }
    if (result.error) {
      // A table that is not deployed must not take the whole backup down with it: the nightly job
      // would fail every night on one name. Skip it, and say which table was skipped.
      if (/could not find the table|does not exist|schema cache/i.test(result.error.message)) {
        onSkip?.(table);
        return rows;
      }
      throw new Error(table + ": " + result.error.message);
    }
    const batch = result.data || [];
    rows.push(...batch);
    if (batch.length < PAGE) return rows;
  }
}

export async function buildBackupJson(
  client: Client,
): Promise<{ body: string; counts: Record<string, number>; skipped: string[] }> {
  const data: Record<string, Row[]> = {};
  const counts: Record<string, number> = {};
  const skipped: string[] = [];
  // Read tables in parallel batches so the whole export fits the serverless time limit.
  const CONCURRENCY = 6;
  const results: Row[][] = new Array(EXPORT_TABLES.length);
  let next = 0;
  const worker = async () => {
    while (next < EXPORT_TABLES.length) {
      const i = next++;
      results[i] = await readTable(client, EXPORT_TABLES[i], (table) => skipped.push(table));
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, EXPORT_TABLES.length) }, worker));
  EXPORT_TABLES.forEach((table, i) => {
    data[table] = results[i];
    counts[table] = results[i].length;
  });
  const body = JSON.stringify({ exported_at: new Date().toISOString(), app: "BARTIKA JEANS", counts, skipped, data });
  return { body, counts, skipped };
}
