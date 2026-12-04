/**
 * Offline writes: changes made on the device with no internet that must reach the server later.
 * Phase 2 of the offline work. Today it carries customer records; the store is generic so stock
 * adjustments and product edits can use the same queue and the same conflict reporting.
 */
export type OfflineWriteKind = "customer" | "stock" | "product" | "product_update";

export type OfflineCustomerPayload = {
  name: string;
  phone: string;
};

/** A stock change made on the device: a delta against the quantity the device last saw. */
export type OfflineStockPayload = {
  variant_id: string;
  label: string;
  delta: number;
  reason: string;
  expected_quantity: number;
};

/** A new product created on the device: one variant with its opening quantity. */
export type OfflineProductPayload = {
  name: string;
  sku: string;
  category: string;
  cost_price: number;
  sale_price: number;
  size: string;
  color: string;
  barcode: string;
  quantity: number;
};

/** A price change on an existing product, carrying the price the device last saw. */
export type OfflineProductUpdatePayload = {
  product_id: string;
  label: string;
  name: string;
  sale_price: number;
  expected_sale_price: number;
};

export type OfflineWriteRecord = {
  id: string;
  kind: OfflineWriteKind;
  payload: OfflineCustomerPayload | OfflineStockPayload | OfflineProductPayload | OfflineProductUpdatePayload;
  created_at: string;
  /** pending: not sent yet. synced: on the server. conflict: the server refused to overwrite, needs a person. failed: a validation error. */
  status: "pending" | "synced" | "conflict" | "failed";
  error?: string;
  customer_id?: string;
  synced_at?: string;
};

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
        if (!db.objectStoreNames.contains("catalog")) db.createObjectStore("catalog", { keyPath: "key" });
        if (!db.objectStoreNames.contains("sales")) db.createObjectStore("sales", { keyPath: "idempotency_key" });
        if (!db.objectStoreNames.contains("writes")) db.createObjectStore("writes", { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("تعذر فتح قاعدة التخزين المحلي"));
    });
  }
  return databasePromise;
}

/**
 * What to do with a customer that may already exist on the server. Never overwrite a real name:
 * only the placeholder "عميل" (the name create_sale writes for a phone-only customer) may be replaced.
 */
export function decideCustomerWrite(
  wanted: OfflineCustomerPayload,
  existing: { id: string; name: string | null } | null,
): { action: "insert" } | { action: "update_name"; customer_id: string } | { action: "conflict"; existing_name: string } {
  if (!existing) return { action: "insert" };
  const existingName = (existing.name || "").trim();
  if (!existingName || existingName === "عميل" || existingName === wanted.name.trim()) {
    return { action: "update_name", customer_id: existing.id };
  }
  return { action: "conflict", existing_name: existingName };
}

/**
 * How to present a stock change the server answered with. The server owns the truth: "applied" and
 * "duplicate" both mean the count is settled, a conflict means someone else changed it first.
 */
export function decideStockWrite(response: {
  status?: string;
  quantity?: number;
  current_quantity?: number;
  error?: string;
}): { status: OfflineWriteRecord["status"]; note: string } {
  if (response.status === "applied") return { status: "synced", note: "تم تعديل المخزون" };
  if (response.status === "duplicate") return { status: "synced", note: "التعديل كان مسجلًا بالفعل" };
  if (response.status === "conflict") {
    return {
      status: "conflict",
      note: `المخزون اتغير على السيرفر وأصبح ${response.current_quantity ?? "?"}. لم يتم تطبيق التعديل.`,
    };
  }
  return { status: "failed", note: response.error || "تعذر تطبيق التعديل" };
}

/**
 * How to present a product write the server answered with. A barcode or SKU that already exists is a
 * conflict for a person, and a price that moved is a conflict too: nothing is overwritten.
 */
export function decideProductWrite(response: {
  status?: string;
  reason?: string;
  existing?: string;
  current_price?: number;
  error?: string;
}): { status: OfflineWriteRecord["status"]; note: string } {
  if (response.status === "applied") return { status: "synced", note: "تم على السيرفر" };
  if (response.status === "duplicate") return { status: "synced", note: "كان مسجلًا بالفعل" };
  if (response.status === "conflict") {
    if (response.reason === "price") {
      return { status: "conflict", note: `السعر على السيرفر أصبح ${response.current_price ?? "?"}. لم يتم التغيير.` };
    }
    const what = response.reason === "sku" ? "الكود" : "الباركود";
    return { status: "conflict", note: `${what} مستخدم بالفعل للمنتج "${response.existing ?? ""}". لم يتم الإضافة.` };
  }
  return { status: "failed", note: response.error || "تعذر تنفيذ التعديل" };
}

export async function queueProductWrite(
  kind: "product" | "product_update",
  payload: OfflineProductPayload | OfflineProductUpdatePayload,
): Promise<OfflineWriteRecord> {
  const db = await openDatabase();
  const record: OfflineWriteRecord = {
    id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    kind,
    payload,
    created_at: new Date().toISOString(),
    status: "pending",
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("writes", "readwrite");
    tx.objectStore("writes").put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("تعذر حفظ التعديل على الجهاز"));
  });
  return record;
}

export async function queueOfflineWrite(payload: OfflineCustomerPayload): Promise<OfflineWriteRecord> {
  const db = await openDatabase();
  const record: OfflineWriteRecord = {
    id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    kind: "customer",
    payload: { name: payload.name.trim().slice(0, 160), phone: payload.phone.trim().slice(0, 30) },
    created_at: new Date().toISOString(),
    status: "pending",
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("writes", "readwrite");
    tx.objectStore("writes").put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("تعذر حفظ التعديل على الجهاز"));
  });
  return record;
}

export async function queueStockWrite(payload: OfflineStockPayload): Promise<OfflineWriteRecord> {
  const db = await openDatabase();
  const record: OfflineWriteRecord = {
    id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    kind: "stock",
    payload: {
      variant_id: payload.variant_id,
      label: payload.label.trim().slice(0, 120),
      delta: Math.trunc(payload.delta),
      reason: payload.reason.trim().slice(0, 200),
      expected_quantity: Math.trunc(payload.expected_quantity),
    },
    created_at: new Date().toISOString(),
    status: "pending",
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("writes", "readwrite");
    tx.objectStore("writes").put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("تعذر حفظ التعديل على الجهاز"));
  });
  return record;
}

export async function listOfflineWrites(): Promise<OfflineWriteRecord[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction("writes", "readonly").objectStore("writes").getAll();
    request.onsuccess = () =>
      resolve((request.result as OfflineWriteRecord[]).sort((a, b) => a.created_at.localeCompare(b.created_at)));
    request.onerror = () => reject(request.error || new Error("تعذر قراءة التعديلات المحفوظة"));
  });
}

export async function updateOfflineWrite(record: OfflineWriteRecord) {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("writes", "readwrite");
    tx.objectStore("writes").put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("تعذر تحديث حالة التعديل"));
  });
}
