import { cairoDayRange } from "./day-range";
import { cairoDate } from "./cairo-time";
import { paymentMethodLabels } from "./payment-labels";
import type { Sheet, Cell } from "./xlsx-writer";

type Row = Record<string, unknown>;
type Result = { data: Row[] | null; error: { message: string } | null };
interface Chain extends PromiseLike<Result> {
  gte(c: string, v: string): Chain;
  lt(c: string, v: string): Chain;
  gt(c: string, v: number): Chain;
  in(c: string, v: string[]): Chain;
  order(c: string, o?: { ascending: boolean }): Chain;
  range(a: number, b: number): Chain;
}
export type DbClient = { from(table: string): { select(columns: string): Chain } };

/** A quantity at or below this counts as a shortage. */
export const LOW_STOCK_LIMIT = 3;
const PAGE = 1000;

const num = (v: unknown) => Number(v || 0);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
// Same names as every screen and the paper receipt: one map, so a new payment method cannot
// show up in an export as a raw database key.
const methodAr: Record<string, string> = paymentMethodLabels;
const statusAr: Record<string, string> = { void: "ملغاة", completed: "معتمدة", posted: "معتمدة" };

export function cairoTime(iso: unknown): string {
  if (!iso) return "";
  const d = new Date(String(iso));
  if (Number.isNaN(d.getTime())) return str(iso);
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Africa/Cairo",
    dateStyle: "short",
    timeStyle: "short",
  }).format(d);
}

async function readAll(build: (from: number, to: number) => Chain, label: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const r = await build(from, from + PAGE - 1);
    if (r.error) throw new Error(label + ": " + r.error.message);
    const batch = r.data || [];
    out.push(...batch);
    if (batch.length < PAGE) return out;
  }
}

async function readByIds(db: DbClient, table: string, columns: string, column: string, ids: string[]): Promise<Row[]> {
  const out: Row[] = [];
  const unique = Array.from(new Set(ids.filter(Boolean)));
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    out.push(...(await readAll((a, b) => db.from(table).select(columns).in(column, chunk).range(a, b), table)));
  }
  return out;
}

export type Period = { from?: string; to?: string };

function ranged(q: Chain, column: string, p: Period): Chain {
  let r = q;
  if (p.from) r = r.gte(column, p.from);
  if (p.to) r = r.lt(column, p.to);
  return r;
}

const read = (db: DbClient, table: string, columns: string, p: Period, orderBy = "created_at") =>
  readAll((a, b) => ranged(db.from(table).select(columns), orderBy, p).order(orderBy).range(a, b), table);

type VariantInfo = { name: string; size: string; color: string; barcode: string; price: number; sku: string };

async function variantMap(db: DbClient, variantIds: string[]): Promise<Map<string, VariantInfo>> {
  const variants = await readByIds(db, "product_variants", "id,product_id,size,color,barcode", "id", variantIds);
  const products = await readByIds(db, "products", "id,name,sku,sale_price", "id", variants.map((v) => str(v.product_id)));
  const pm = new Map(products.map((p) => [str(p.id), p]));
  return new Map(
    variants.map((v) => {
      const p = pm.get(str(v.product_id));
      return [
        str(v.id),
        {
          name: str(p?.name),
          size: str(v.size),
          color: str(v.color),
          barcode: str(v.barcode),
          price: num(p?.sale_price),
          sku: str(p?.sku),
        },
      ];
    }),
  );
}

export type DayReport = {
  title: string;
  day: string | null;
  summary: { label: string; value: string | number }[];
  sheets: Sheet[];
  note: string;
};

async function buildSheets(db: DbClient, p: Period, canExpenses: boolean): Promise<{ sheets: Sheet[]; summary: { label: string; value: string | number }[] }> {
  const sales = await read(db, "sales", "id,invoice_number,created_at,status,subtotal,discount_amount,shipping_amount,total,paid,due,customer_id,seller_id,source_online_order_id", p);
  const saleIds = sales.map((s) => str(s.id));
  const invoiceOf = new Map(sales.map((s) => [str(s.id), num(s.invoice_number)]));
  const customers = await readByIds(db, "customers", "id,name,phone", "id", sales.map((s) => str(s.customer_id)));
  const customerOf = new Map(customers.map((c) => [str(c.id), c]));
  const sellers = await readByIds(db, "profiles", "id,full_name", "id", sales.map((s) => str(s.seller_id)));
  const sellerOf = new Map(sellers.map((s) => [str(s.id), str(s.full_name)]));

  const items = await readByIds(db, "sale_items", "sale_id,product_name_snapshot,barcode_snapshot,quantity,unit_price,line_total,discount_amount", "sale_id", saleIds);
  const pays = await read(db, "payments", "sale_id,method,amount,reference,created_at", p);
  const missing = pays.map((x) => str(x.sale_id)).filter((id) => !invoiceOf.has(id));
  for (const s of await readByIds(db, "sales", "id,invoice_number", "id", missing)) invoiceOf.set(str(s.id), num(s.invoice_number));

  const moves = await read(db, "stock_movements", "variant_id,created_at,movement_type,quantity_delta,reason", p);
  const purchases = await read(db, "purchase_invoices", "id,created_at,invoice_reference,supplier_id,subtotal,paid,due,status", p);
  const purchaseItems = await readByIds(db, "purchase_items", "purchase_id,variant_id,quantity,unit_cost", "purchase_id", purchases.map((x) => str(x.id)));
  const supPays = await read(db, "supplier_payments", "created_at,supplier_id,purchase_invoice_id,amount,payment_method,reference", p);
  const expenses = canExpenses ? await read(db, "expenses", "created_at,category,description,amount,payment_method", p) : [];
  const settlements = await read(db, "exchange_settlements", "created_at,direction,payment_method,amount,reference,exchange_id", p);
  const exchanges = await read(db, "exchanges", "id,created_at,exchange_type,reason,price_difference,status,original_sale_id", p);
  // exchange_items carries no timestamp of its own; the day is the parent exchange's.
  const exchangeItems = await readByIds(db, "exchange_items", "exchange_id,returned_variant_id,replacement_variant_id,quantity", "exchange_id", exchanges.map((x) => str(x.id)));
  const cash = await read(db, "cash_sessions", "opened_at,closed_at,opening_cash,expected_cash,counted_cash,variance,status", p, "opened_at");
  const online = await read(db, "online_orders", "*", p);

  const inventory = await readAll((a, b) => db.from("inventory").select("variant_id,quantity,reserved_quantity").order("variant_id").range(a, b), "inventory");
  const suppliers = await readAll((a, b) => db.from("suppliers").select("id,name,phone,address").order("id").range(a, b), "suppliers");
  const openPurchases = await readAll((a, b) => db.from("purchase_invoices").select("id,created_at,invoice_reference,supplier_id,subtotal,paid,due").gt("due", 0).order("created_at").range(a, b), "purchase_invoices");

  const vm = await variantMap(
    db,
    [
      ...moves.map((m) => str(m.variant_id)),
      ...purchaseItems.map((i) => str(i.variant_id)),
      ...inventory.map((i) => str(i.variant_id)),
      ...exchangeItems.flatMap((x) => [str(x.returned_variant_id), str(x.replacement_variant_id)]),
    ],
  );
  const vname = (id: unknown) => {
    const v = vm.get(str(id));
    return v ? [v.name, v.size, v.color].filter(Boolean).join(" / ") : "";
  };
  const exchangeOf = new Map(exchanges.map((x) => [str(x.id), x]));
  const supplierName = new Map(suppliers.map((s) => [str(s.id), str(s.name)]));

  const live = sales.filter((s) => s.status !== "void");
  const sum = (rows: Row[], k: string) => rows.reduce((a, r) => a + num(r[k]), 0);
  const byMethod: Record<string, number> = {};
  const voidIds = new Set(sales.filter((s) => s.status === "void").map((s) => str(s.id)));
  for (const x of pays) if (!voidIds.has(str(x.sale_id))) byMethod[str(x.method)] = (byMethod[str(x.method)] || 0) + num(x.amount);
  const refunds = settlements.filter((s) => s.direction === "refund").reduce((a, s) => a + num(s.amount), 0);
  // Excel cells stay real numbers: an accountant's SUM has to work, whatever digits his machine shows.
  const money = (v: number) => Math.round((Number(v) || 0) * 100) / 100;

  const shortages = inventory
    .filter((i) => num(i.quantity) <= LOW_STOCK_LIMIT)
    .sort((a, b) => num(a.quantity) - num(b.quantity))
    .map((i): Cell[] => [vname(i.variant_id), vm.get(str(i.variant_id))?.barcode ?? "", num(i.quantity), num(i.reserved_quantity), num(i.quantity) <= 0 ? "نفد" : "منخفض"]);

  const summary = [
    { label: "عدد الفواتير (دون الملغاة)", value: String(live.length) },
    { label: "إجمالي المبيعات", value: money(sum(live, "total")) },
    { label: "إجمالي الخصومات", value: money(sum(live, "discount_amount")) },
    { label: "المدفوع", value: money(sum(live, "paid")) },
    { label: "المتبقي (آجل)", value: money(sum(live, "due")) },
    ...Object.keys(methodAr).map((m) => ({ label: "مقبوضات " + methodAr[m], value: money(byMethod[m] || 0) })),
    ...(canExpenses ? [{ label: "إجمالي المصروفات", value: money(sum(expenses, "amount")) }] : []),
    { label: "مبالغ مردودة للعملاء", value: money(refunds) },
    { label: "أصناف نفدت أو منخفضة (≤ " + LOW_STOCK_LIMIT + ")", value: String(shortages.length) },
    { label: "فواتير موردين غير مسددة", value: String(openPurchases.length) },
  ];

  const sheets: Sheet[] = [
    { name: "الملخص", headers: ["البند", "القيمة"], rows: summary.map((s) => [s.label, s.value]) },
    {
      name: "الفواتير",
      headers: ["رقم الفاتورة", "الوقت", "الحالة", "العميل", "الهاتف", "البائع", "الإجمالي قبل الخصم", "الخصم", "الشحن", "الصافي", "المدفوع", "المتبقي", "طلب إلكتروني"],
      rows: sales.map((s): Cell[] => {
        const c = customerOf.get(str(s.customer_id));
        return [num(s.invoice_number), cairoTime(s.created_at), statusAr[str(s.status)] || str(s.status), str(c?.name), str(c?.phone), sellerOf.get(str(s.seller_id)) || "", num(s.subtotal), num(s.discount_amount), num(s.shipping_amount), num(s.total), num(s.paid), num(s.due), s.source_online_order_id ? "نعم" : ""];
      }),
    },
    {
      name: "بنود الفواتير",
      headers: ["رقم الفاتورة", "الصنف", "الباركود", "الكمية", "السعر", "الإجمالي", "الخصم"],
      rows: items.map((i): Cell[] => [invoiceOf.get(str(i.sale_id)) ?? "", str(i.product_name_snapshot), str(i.barcode_snapshot), num(i.quantity), num(i.unit_price), num(i.line_total), num(i.discount_amount)]),
    },
    {
      name: "المدفوعات",
      headers: ["الوقت", "رقم الفاتورة", "الطريقة", "المبلغ", "المرجع"],
      rows: pays.map((x): Cell[] => [cairoTime(x.created_at), invoiceOf.get(str(x.sale_id)) ?? "", methodAr[str(x.method)] || str(x.method), num(x.amount), str(x.reference)]),
    },
    {
      name: "حركة المخزون",
      headers: ["الوقت", "الصنف", "النوع", "التغير", "السبب"],
      rows: moves.map((m): Cell[] => [cairoTime(m.created_at), vname(m.variant_id), str(m.movement_type), num(m.quantity_delta), str(m.reason)]),
    },
    { name: "النواقص", headers: ["الصنف", "الباركود", "الكمية الحالية", "المحجوز", "الحالة"], rows: shortages },
    {
      name: "المخزون الحالي",
      headers: ["الصنف", "الباركود", "الكمية", "المحجوز", "سعر البيع"],
      rows: inventory.map((i): Cell[] => [vname(i.variant_id), vm.get(str(i.variant_id))?.barcode ?? "", num(i.quantity), num(i.reserved_quantity), vm.get(str(i.variant_id))?.price ?? 0]),
    },
    {
      name: "المشتريات",
      headers: ["الوقت", "مرجع الفاتورة", "المورد", "الإجمالي", "المدفوع", "المتبقي", "الحالة"],
      rows: purchases.map((x): Cell[] => [cairoTime(x.created_at), str(x.invoice_reference), supplierName.get(str(x.supplier_id)) || "", num(x.subtotal), num(x.paid), num(x.due), str(x.status)]),
    },
    {
      name: "بنود المشتريات",
      headers: ["مرجع الفاتورة", "الصنف", "الكمية", "تكلفة الوحدة"],
      rows: purchaseItems.map((i): Cell[] => [str(purchases.find((x) => str(x.id) === str(i.purchase_id))?.invoice_reference), vname(i.variant_id), num(i.quantity), num(i.unit_cost)]),
    },
    {
      name: "مدفوعات الموردين",
      headers: ["الوقت", "المورد", "المبلغ", "الطريقة", "المرجع"],
      rows: supPays.map((x): Cell[] => [cairoTime(x.created_at), supplierName.get(str(x.supplier_id)) || "", num(x.amount), methodAr[str(x.payment_method)] || str(x.payment_method), str(x.reference)]),
    },
    {
      name: "مستحقات الموردين",
      headers: ["المورد", "الهاتف", "مرجع الفاتورة", "التاريخ", "الإجمالي", "المدفوع", "المتبقي"],
      rows: openPurchases.map((x): Cell[] => {
        const s = suppliers.find((q) => str(q.id) === str(x.supplier_id));
        return [str(s?.name), str(s?.phone), str(x.invoice_reference), cairoTime(x.created_at), num(x.subtotal), num(x.paid), num(x.due)];
      }),
    },
    ...(canExpenses
      ? [{ name: "المصروفات", headers: ["الوقت", "التصنيف", "الوصف", "المبلغ", "الطريقة"], rows: expenses.map((x): Cell[] => [cairoTime(x.created_at), str(x.category), str(x.description), num(x.amount), methodAr[str(x.payment_method)] || str(x.payment_method)]) }]
      : []),
    {
      name: "الاستبدال والمرتجعات",
      headers: ["الوقت", "النوع", "السبب", "فرق السعر", "الحالة", "فاتورة أصلية"],
      rows: exchanges.map((x): Cell[] => [cairoTime(x.created_at), str(x.exchange_type), str(x.reason), num(x.price_difference), str(x.status), invoiceOf.get(str(x.original_sale_id)) ?? ""]),
    },
    {
      // The stock history shows one netted row per variant; these are the pieces behind it, so the
      // sheet still says how many actually moved.
      name: "بنود الاستبدال",
      headers: ["الوقت", "فاتورة أصلية", "القطعة المرتجعة", "البديل", "العدد"],
      rows: exchangeItems.map((x): Cell[] => {
        const head = exchangeOf.get(str(x.exchange_id));
        return [
          cairoTime(head?.created_at),
          head ? invoiceOf.get(str(head.original_sale_id)) ?? "" : "",
          vname(x.returned_variant_id),
          x.replacement_variant_id ? vname(x.replacement_variant_id) : "بدون بديل",
          num(x.quantity),
        ];
      }),
    },
    {
      name: "تسويات الاستبدال",
      headers: ["الوقت", "الاتجاه", "الطريقة", "المبلغ", "المرجع"],
      rows: settlements.map((x): Cell[] => [cairoTime(x.created_at), x.direction === "refund" ? "رد للعميل" : "تحصيل", methodAr[str(x.payment_method)] || str(x.payment_method), num(x.amount), str(x.reference)]),
    },
    {
      name: "الخزينة",
      headers: ["فتح", "إغلاق", "رصيد الافتتاح", "المتوقع", "المعدود", "الفرق", "الحالة"],
      rows: cash.map((x): Cell[] => [cairoTime(x.opened_at), cairoTime(x.closed_at), num(x.opening_cash), x.expected_cash === null ? "" : num(x.expected_cash), x.counted_cash === null ? "" : num(x.counted_cash), x.variance === null ? "" : num(x.variance), str(x.status)]),
    },
    ...(online.length
      ? [{ name: "الطلبات الإلكترونية", headers: Object.keys(online[0]), rows: online.map((o): Cell[] => Object.keys(online[0]).map((k) => (typeof o[k] === "object" && o[k] ? JSON.stringify(o[k]) : (o[k] as Cell)))) }]
      : []),
  ];
  return { sheets, summary };
}

export async function buildDayReport(db: DbClient, day: string, canExpenses = true): Promise<DayReport> {
  const { sheets, summary } = await buildSheets(db, cairoDayRange(day), canExpenses);
  return {
    title: "تقرير يوم " + day,
    day,
    summary,
    sheets,
    note: "اليوم بتوقيت القاهرة. المخزون الحالي والنواقص ومستحقات الموردين لقطة وقت التوليد وليست لقطة نهاية اليوم. الفواتير الملغاة ظاهرة في الفواتير ومستبعدة من الإجماليات.",
  };
}

/** All-time (or since `from`) running workbook: every record to date, rebuilt from the database so it always equals the data. */
export async function buildRunningReport(db: DbClient, from?: string, canExpenses = true): Promise<DayReport> {
  const { sheets, summary } = await buildSheets(db, from ? { from } : {}, canExpenses);
  return {
    title: from ? "السجل التراكمي منذ " + cairoDate(from) : "السجل التراكمي الكامل",
    day: null,
    summary,
    sheets,
    note: "يُعاد بناؤه يوميًا من قاعدة البيانات، فيشمل كل السجلات حتى لحظة التوليد.",
  };
}
