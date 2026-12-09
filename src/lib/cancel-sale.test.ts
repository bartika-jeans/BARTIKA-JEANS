import { readFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const migration = readFileSync(
  join(process.cwd(), "supabase/migrations/20261209110000_0115_cancel_sale.sql"),
  "utf8",
);

// The rules the screen and the database both have to keep.
describe("cancelling an invoice, in the migration", () => {
  it("keeps the invoice and its number instead of deleting it", () => {
    expect(migration).toContain("update public.sales set status = 'void' where id = p_sale_id");
    expect(migration).not.toMatch(/delete\s+from\s+public\.sales/i);
  });

  it("reverses every effect create_sale can have", () => {
    for (const effect of [
      "update public.inventory",
      "insert into public.stock_movements",
      "insert into public.store_credit_entries",
      "insert into public.loyalty_entries",
      "update public.coupons set used_count",
    ]) {
      expect(migration).toContain(effect);
    }
  });

  it("is admin-only, needs a reason, and refuses a second cancellation", () => {
    expect(migration).toContain("if not public.is_admin() then");
    expect(migration).toContain("اكتب سبب إلغاء الفاتورة");
    expect(migration).toContain("ملغاة بالفعل");
  });

  it("refuses the cases whose reversal belongs somewhere else", () => {
    expect(migration).toContain("عمليات استبدال أو مرتجع؛ لا يمكن إلغاؤها");
    expect(migration).toContain("ناتجة عن تسليم تقسيط");
    expect(migration).toContain("ناتجة عن طلب متجر");
  });

  it("records a cancellation that crossed a closed day instead of rewriting it", () => {
    expect(migration).toContain("crossed_closed_day");
    expect(migration).toContain("v_session.status <> 'open'");
    expect(migration).toContain("insert into public.expenses");
  });

  it("keeps the record itself: who, when, why, what was reversed", () => {
    for (const field of [
      "cancelled_by",
      "cancelled_at",
      "reason",
      "reversed",
      "refund_amount",
      "refund_method",
    ]) {
      expect(migration).toContain(field);
    }
  });
});

// The same rules, against a real database with every migration applied: a cancellation that
// leaves stock, money, points or balances out of step fails here.
describe("cancelling an invoice, in the database", () => {
  const UID = "11111111-1111-1111-1111-111111111111";
  const PID = "22222222-2222-2222-2222-222222222222";
  const VID = "33333333-3333-3333-3333-333333333333";
  const CID = "44444444-4444-4444-4444-444444444444";
  let db: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
  let socket: { stop: () => Promise<void> } | undefined;

  const q = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows;
  const one = async (sql: string, params: unknown[] = []) => (await q(sql, params))[0];
  const stock = async () => Number((await one("select quantity from public.inventory where variant_id=$1", [VID])).quantity);

  beforeAll(async () => {
    process.env.BARTIKA_DB_PORT = "5444";
    const dir = mkdtempSync(join(tmpdir(), "cancel-sale-"));
    const mod = (await import("../../device/db.mjs")) as unknown as {
      startDb: (dir: string, cloud: string, device: string) => Promise<{ db: typeof db; socket: { stop: () => Promise<void> } }>;
    };
    const started = await mod.startDb(dir, join(process.cwd(), "supabase/migrations"), join(process.cwd(), "device/migrations"));
    db = started.db;
    socket = started.socket;
    await q("insert into auth.users(id,email) values($1,$2)", [UID, "cancel@test.local"]);
    await q("update public.profiles set role='admin', is_active=true, max_discount_percent=100 where id=$1", [UID]);
    await q("insert into public.products(id,name,sku,category,sale_price,is_active) values($1,'تيشيرت','SKU-1','t',500,true)", [PID]);
    await q("insert into public.product_variants(id,product_id,barcode) values($1,$2,'BC-1')", [VID, PID]);
    await q("insert into public.inventory(variant_id,quantity) values($1,100)", [VID]);
    await q("insert into public.customers(id,name,phone) values($1,'عميل','01000000000')", [CID]);
    await q("insert into public.invoice_number_blocks(device_code,from_no,to_no,next_no) values('dev',5000,5199,5000)");
    await q("insert into public.coupons(code,kind,value,min_total,is_active,max_uses,used_count) values('EID10','percent',10,0,true,100,0)");
    await q("update public.store_settings set loyalty_points_per_100=1, loyalty_point_value=1 where id=1");
    await q("insert into public.store_credit_entries(customer_id, amount, kind, note) values($1,300,'return_credit','رصيد افتتاحي')", [CID]);
    await q("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: UID, role: "authenticated" })]);
    await q("select public.set_customer_credit_limit($1,$2)", [CID, 5000]);
  }, 180_000);

  afterAll(async () => {
    await socket?.stop();
  });

  const sale = async (payments: { method: string; amount: number }[], opts: { phone?: string; coupon?: string } = {}) =>
    (await q("select public.create_sale($1,$2::jsonb,$3::jsonb,$4,$5,$6,$7,$8) as s", [
      crypto.randomUUID(),
      JSON.stringify([{ variant_id: VID, quantity: 1 }]),
      JSON.stringify(payments),
      0,
      opts.phone || null,
      null,
      "dev",
      opts.coupon || null,
    ]))[0].s as { id: string; invoice_number: number; total: number };

  it("puts stock, credit, points and the coupon back, and marks the invoice void", async () => {
    const s = await sale([{ method: "store_credit", amount: 200 }, { method: "cash", amount: 250 }], {
      phone: "01000000000",
      coupon: "EID10",
    });
    expect(await stock()).toBe(99);
    expect(Number((await one("select balance from public.customer_store_credit where customer_id=$1", [CID])).balance)).toBe(100);
    expect(Number((await one("select coalesce(sum(points),0) as p from public.loyalty_entries where customer_id=$1", [CID])).p)).toBe(4);
    expect(Number((await one("select used_count from public.coupons where code='EID10'")).used_count)).toBe(1);

    const r = (await q("select public.cancel_sale($1,$2,$3) as r", [s.id, "العميل رجع الفاتورة", "store_credit"]))[0].r as Record<string, unknown>;
    expect(r.ok).toBe(true);
    expect(r.stock_returned).toBe(1);
    expect(r.credit_restored).toBe(200);
    expect(r.points_withdrawn).toBe(4);
    expect(r.coupon_freed).toBe(true);

    expect(await stock()).toBe(100);
    // 300 opening - 200 spent + 200 back + 450 refunded as store credit
    expect(Number((await one("select balance from public.customer_store_credit where customer_id=$1", [CID])).balance)).toBe(750);
    expect(Number((await one("select coalesce(sum(points),0) as p from public.loyalty_entries where customer_id=$1", [CID])).p)).toBe(0);
    expect(Number((await one("select used_count from public.coupons where code='EID10'")).used_count)).toBe(0);
    expect((await one("select status from public.sales where id=$1", [s.id])).status).toBe("void");
    const record = await one("select invoice_number, reason, refund_amount, crossed_closed_day from public.sale_cancellations where sale_id=$1", [s.id]);
    expect(record.invoice_number).toBe(s.invoice_number);
    expect(record.reason).toBe("العميل رجع الفاتورة");
  }, 60_000);

  it("takes the cash back out of the drawer and refuses a second cancellation", async () => {
    const s = await sale([{ method: "cash", amount: 500 }]);
    const session = (await one("select id from public.cash_sessions where seller_id=$1 and status='open'", [UID])).id;
    const before = (await one("select public.cash_session_expected($1) as e", [session])).e as { expected: number };
    expect(Number(before.expected)).toBe(500);
    await q("select public.cancel_sale($1,$2,$3)", [s.id, "خطأ في الفاتورة", "cash"]);
    const after = (await one("select public.cash_session_expected($1) as e", [session])).e as { expected: number };
    expect(Number(after.expected)).toBe(0);
    await expect(q("select public.cancel_sale($1,$2,$3)", [s.id, "تاني", "cash"])).rejects.toThrow(/ملغاة بالفعل/);
  }, 60_000);

  it("refuses a sale that already has an exchange on it", async () => {
    const s = await sale([{ method: "cash", amount: 500 }]);
    const item = (await one("select id from public.sale_items where sale_id=$1", [s.id])).id;
    await q("select public.process_sale_exchange($1,$2,$3,$4::jsonb,$5,$6)", [
      s.id, "مقاس غلط", "defect", JSON.stringify([{ sale_item_id: item, quantity: 1 }]), "cash", null,
    ]);
    await expect(q("select public.cancel_sale($1,$2,$3)", [s.id, "محاولة إلغاء", "cash"])).rejects.toThrow(/استبدال أو مرتجع/);
  }, 60_000);
});
