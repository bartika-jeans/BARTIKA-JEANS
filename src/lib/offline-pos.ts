export type OfflineSalePayload = {
  idempotency_key: string;
  items: { variant_id: string; quantity: number }[];
  payments: { method: "cash" | "instapay" | "visa" | "store_credit" | "loyalty_points"; amount: number; reference?: string }[];
  discount_percent: number;
  coupon_code?: string;
  customer_phone?: string;
  customer_name?: string;
  offline_ref?: string;
};

export type OfflineSaleRecord = {
  idempotency_key: string;
  payload: OfflineSalePayload;
  created_at: string;
  status: "pending" | "needs_review" | "synced";
  error?: string;
  invoice_number?: number;
  sale_id?: string;
  local_number?: string;
};

export type CachedCatalog = {
  key: "latest";
  items: {
    variant_id: string;
    product_id?: string | null;
    product_name: string;
    sku: string;
    barcode: string;
    size: string | null;
    color: string | null;
    price: number;
    stock: number;
  }[];
  maxDiscount: number;
  store?: Record<string, unknown>;
  /** Customers cached for the offline admin view (read-only). */
  customers?: { id: string; name: string | null; phone: string | null }[];
  /** Server-side report numbers cached while online, so the offline page can show them "as of". */
  reports?: {
    generated_at: string;
    day: string;
    today: { sales_count: number; sales_total: number; paid_total: number; due_total: number; discount_total: number; net_profit: number | null };
    week: { sales_count: number; sales_total: number; paid_total: number; due_total: number; discount_total: number; net_profit: number | null };
    low_stock_count: number;
  };
  /** Set when the server catalog came back empty while the device still had products: the shop data
   *  was reset, so offline selling must wait for a fresh online snapshot instead of selling dead items. */
  resetAt?: string;
  updatedAt: string;
};

export type InvoiceBlock = { device_code: string; from_no: number; to_no: number; next_no: number };

const DB_NAME = "bartika-offline-pos";
const DB_VERSION = 2;
let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("التخزين المحلي غير متاح على هذا المتصفح"));
  }
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("catalog")) {
          db.createObjectStore("catalog", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("sales")) {
          db.createObjectStore("sales", { keyPath: "idempotency_key" });
        }
        if (!db.objectStoreNames.contains("writes")) {
          db.createObjectStore("writes", { keyPath: "id" });
        }
      };
      request.onsuccess = () => {
        if (typeof navigator !== "undefined" && navigator.storage?.persist) {
          void navigator.storage.persist().catch(() => false);
        }
        resolve(request.result);
      };
      request.onerror = () => reject(request.error || new Error("تعذر فتح قاعدة التخزين المحلي"));
    });
  }
  return databasePromise;
}

export async function cachePosCatalog(value: Omit<CachedCatalog, "key" | "updatedAt">) {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("catalog", "readwrite");
    tx.objectStore("catalog").put({ ...value, key: "latest", updatedAt: new Date().toISOString() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("تعذر حفظ كتالوج البيع"));
  });
}

export async function readCachedPosCatalog(): Promise<CachedCatalog | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction("catalog", "readonly").objectStore("catalog").get("latest");
    request.onsuccess = () => resolve((request.result as CachedCatalog | undefined) || null);
    request.onerror = () => reject(request.error || new Error("تعذر قراءة كتالوج البيع المحفوظ"));
  });
}

export async function enqueueOfflineSale(payload: OfflineSalePayload) {
  const db = await openDatabase();
  const record: OfflineSaleRecord = {
    idempotency_key: payload.idempotency_key,
    payload,
    created_at: new Date().toISOString(),
    status: "pending",
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("sales", "readwrite");
    tx.objectStore("sales").put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("تعذر حفظ البيع دون اتصال"));
  });
  return record;
}

export async function listOfflineSales(): Promise<OfflineSaleRecord[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction("sales", "readonly").objectStore("sales").getAll();
    request.onsuccess = () => resolve((request.result as OfflineSaleRecord[]).sort((a,b)=>a.created_at.localeCompare(b.created_at)));
    request.onerror = () => reject(request.error || new Error("تعذر قراءة قائمة المبيعات المحفوظة"));
  });
}

export async function updateOfflineSale(record: OfflineSaleRecord) {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("sales", "readwrite");
    tx.objectStore("sales").put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("تعذر تحديث حالة البيع المحلي"));
  });
}

/** This device's short code (A, B, ...) used for temporary numbers and number blocks. */
export async function readDeviceCode(): Promise<string> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction("catalog", "readonly").objectStore("catalog").get("device");
    request.onsuccess = () => {
      const row = request.result as { code?: string } | undefined;
      resolve((row?.code || "A").toUpperCase());
    };
    request.onerror = () => reject(request.error || new Error("تعذر قراءة كود الجهاز"));
  });
}

/** The device's reserved block of real invoice numbers (see migration 0052/0053). */
export async function readInvoiceBlock(): Promise<InvoiceBlock | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction("catalog", "readonly").objectStore("catalog").get("block");
    request.onsuccess = () => resolve((request.result as InvoiceBlock | undefined) || null);
    request.onerror = () => reject(request.error || new Error("تعذر قراءة أرقام الفواتير المحجوزة"));
  });
}

export async function saveInvoiceBlock(block: InvoiceBlock) {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("catalog", "readwrite");
    tx.objectStore("catalog").put({ key: "block", ...block });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("تعذر حفظ أرقام الفواتير المحجوزة"));
  });
}
