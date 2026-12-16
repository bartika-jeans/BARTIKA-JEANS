"use server";

import { revalidatePath } from "next/cache";
import { actionError, actionFail, actionOk, dbMessage, type ActionState } from "@/lib/action-result";
import { redirect } from "next/navigation";
import { receiptConfigSchema, RECEIPT_TOGGLES } from "@/lib/receipt-config";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getSessionContext, requireAdmin, requireUser } from "@/lib/auth";
import { normalizeVariantBarcodes } from "@/lib/barcode";
import { describeSaleError } from "@/lib/pos-errors";
import { computeDeposit, normalizeDeliveryLocation } from "@/lib/checkout";
import { buildSettingsPatch } from "@/lib/settings-patch";
import { cleanVideoTitle } from "@/lib/store-videos";
import { cloudinaryEnv } from "@/lib/cloudinary-backup";
import { PROOFS_FOLDER, signPrivateUpload, uploadPrivateFile } from "@/lib/cloudinary-private";

export async function signIn(formData: FormData) {
  const email = String(formData.get("email") || "").trim();
  const password = String(formData.get("password") || "");
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    const message = process.env.DEVICE_LOCAL === "1" && error.status === 503
      ? "تعذر الاتصال بالسيرفر السحابي للتحقق من الحساب. تأكد من الإنترنت وتسجيل الجهاز ثم حاول مرة أخرى."
      : "بيانات الدخول غير صحيحة";
    redirect(`/login?error=${encodeURIComponent(message)}`);
  }
  redirect("/dashboard");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

const storeSettingsSchema = z.object({
  store_name: z.string().trim().min(2).max(100),
  store_name_ar: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(30),
  address: z.string().trim().max(250),
  facebook_url: z.union([z.literal(""), z.string().url()]),
  instagram_url: z.union([z.literal(""), z.string().url()]),
  tiktok_url: z.union([z.literal(""), z.string().url()]),
  youtube_url: z.union([z.literal(""), z.string().url()]),
  telegram_url: z.union([z.literal(""), z.string().url()]),
  x_url: z.union([z.literal(""), z.string().url()]),
  maps_url: z.union([z.literal(""), z.string().url()]),
  whatsapp_url: z.union([z.literal(""), z.string().url()]),
  whatsapp_number: z.union([z.literal(""), z.string().trim().max(20)]),
  instapay_ipa: z.string().trim().max(120),
  instapay_url: z.union([z.literal(""), z.string().url()]),
  exchange_days: z.coerce.number().int().min(0).max(30),
  quick_discount_percent: z.coerce.number().finite().min(0).max(20),
  deposit_percent: z.coerce.number().finite().min(0).max(100).optional(),
  deposit_minimum: z.coerce.number().finite().min(0).optional(),
  loyalty_points_per_100: z.coerce.number().finite().min(0).max(100).optional(),
  loyalty_point_value: z.coerce.number().finite().min(0).max(1000).optional(),
});

export async function updateStoreSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = storeSettingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return actionFail("راجع بيانات المتجر والروابط قبل الحفظ");
  }

  const values = parsed.data;
  const { data, error } = await supabase
    .from("store_settings")
    .update({
      store_name: values.store_name,
      store_name_ar: values.store_name_ar,
      phone: values.phone || null,
      address: values.address || null,
      facebook_url: values.facebook_url || null,
      instagram_url: values.instagram_url || null,
      tiktok_url: values.tiktok_url || null,
      youtube_url: values.youtube_url || null,
      telegram_url: values.telegram_url || null,
      x_url: values.x_url || null,
      maps_url: values.maps_url || null,
      whatsapp_url: values.whatsapp_url || null,
      whatsapp_number: values.whatsapp_number || null,
      instapay_ipa: values.instapay_ipa || null,
      instapay_url: values.instapay_url || null,
      exchange_days: values.exchange_days,
      quick_discount_percent: values.quick_discount_percent,
      ...(values.deposit_percent === undefined ? {} : { deposit_percent: values.deposit_percent }),
      ...(values.deposit_minimum === undefined ? {} : { deposit_minimum: values.deposit_minimum }),
    })
    .eq("id", 1)
    .select("id")
    .maybeSingle();

  if (error) return actionFail(dbMessage(error));
  if (!data) return actionFail("لم يتم العثور على سجل إعدادات المتجر");

  revalidatePath("/settings");
  revalidatePath("/");
  revalidatePath("/login");
  revalidatePath("/shop");
  return { ...actionOk(), message: "تم الحفظ." };
}

/** Settings save one section at a time: only the fields the section posts are validated and written. */
const storeSettingsSectionSchema = storeSettingsSchema.partial();

export async function updateStoreSettingsSection(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = storeSettingsSectionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionFail("راجع القيم في هذا القسم قبل الحفظ");
  const values = parsed.data as Record<string, string | number | undefined>;

  const patch = buildSettingsPatch(values);
  if (!Object.keys(patch).length) return actionFail("مفيش أي قيمة للحفظ في هذا القسم");

  const { data, error } = await supabase
    .from("store_settings")
    .update(patch)
    .eq("id", 1)
    .select("id")
    .maybeSingle();

  if (error) return actionFail(dbMessage(error));
  if (!data) return actionFail("لم يتم العثور على سجل إعدادات المتجر");

  revalidatePath("/settings");
  revalidatePath("/");
  revalidatePath("/login");
  revalidatePath("/shop");
  return { ...actionOk(), message: "تم الحفظ." };
}

export async function updateReceiptConfig(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const raw: Record<string, unknown> = {};
  for (const { key } of RECEIPT_TOGGLES) raw[key] = formData.get(key) === "on";
  raw.title = String(formData.get("title") ?? "");
  raw.footer_text = String(formData.get("footer_text") ?? "");
  raw.extra_note = String(formData.get("extra_note") ?? "");
  raw.location_url = String(formData.get("location_url") ?? "");
  // The shop prints on 80mm rolls only; the setting is kept for stored configs but is no longer a choice.
  raw.paper_width = "80";
  raw.receipt_language = formData.get("receipt_language") === "en" ? "en" : "ar";
  const parsed = receiptConfigSchema.safeParse(raw);
  if (!parsed.success) return actionFail("راجع بيانات تصميم الفاتورة قبل الحفظ");

  const { error } = await supabase
    .from("store_settings")
    .update({ receipt_config: parsed.data })
    .eq("id", 1);
  if (error) {
    if (/receipt_config/.test(error.message)) {
      return actionFail("عمود تصميم الفاتورة غير موجود في قاعدة البيانات بعد. شغّل ملف SQL الخاص به من Supabase أولًا.");
    }
    return actionFail(error.message);
  }
  revalidatePath("/settings");
  revalidatePath("/invoices");
  return { ...actionOk(), message: "تم الحفظ." };
}

const productSchema = z.object({
  name: z.string().trim().min(2).max(160),
  name_en: z.string().trim().max(160).optional(),
  description_en: z.string().trim().max(2000).optional(),
  sku: z.string().trim().min(2).max(80),
  category: z.string().trim().max(80).optional(),
  // Cost is what makes the profit reports possible: with a zero cost the reports return a null
  // profit for every line that touches the product, so the owner sees no margin at all.
  cost: z.coerce.number().finite().positive("سعر التكلفة مطلوب لحساب الربح"),
  price: z.coerce.number().finite().positive(),
  variants_json: z.string().min(2),
  image_url: z.union([z.string().url(), z.literal("")]).optional(),
  image_public_id: z.union([z.string().trim().max(255), z.literal("")]).optional(),
});

const productVariantSchema = z.object({
  size: z.string().trim().max(40),
  color: z.string().trim().max(60),
  barcode: z.string().trim().max(64),
  opening_quantity: z.number().int().min(0),
});

export async function addProduct(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = productSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionFail("راجع بيانات المنتج والسعر");

  const product = parsed.data;
  let decodedVariants: unknown;
  try {
    decodedVariants = JSON.parse(product.variants_json);
  } catch {
    return actionFail("بيانات المقاسات والألوان غير صالحة");
  }

  const parsedVariants = z.array(productVariantSchema).min(1).max(100).safeParse(decodedVariants);
  if (!parsedVariants.success) {
    return actionFail("راجع المقاسات والألوان والباركود والكميات الافتتاحية");
  }

  const variants = normalizeVariantBarcodes(parsedVariants.data);
  const optionKeys = variants.map((variant) =>
    `${variant.size.normalize("NFKC").toLocaleLowerCase("ar")}::${variant.color.normalize("NFKC").toLocaleLowerCase("ar")}`,
  );
  if (new Set(optionKeys).size !== optionKeys.length) {
    return actionFail("لا يمكن تكرار نفس تركيبة المقاس واللون داخل المنتج");
  }

  const explicitBarcodes = variants
    .map((variant) => variant.barcode.trim().toLocaleLowerCase("en"))
    .filter(Boolean);
  if (new Set(explicitBarcodes).size !== explicitBarcodes.length) {
    return actionFail("لا يمكن تكرار الباركود داخل المنتج");
  }

  const imageUrl = product.image_url || "";
  const imagePublicId = product.image_public_id || "";

  if (Boolean(imageUrl) !== Boolean(imagePublicId)) {
    return actionFail("ارفع الصورة واحفظ رابطها ومعرّفها معًا");
  }

  if (imageUrl) {
    let parsedImageUrl: URL;
    try {
      parsedImageUrl = new URL(imageUrl);
    } catch {
      return actionFail("رابط صورة المنتج غير صالح");
    }

    // Photos may live in Cloudinary or in the Supabase Storage bucket the upload route writes to.
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const fromCloudinary =
      Boolean(cloudName) &&
      parsedImageUrl.hostname === "res.cloudinary.com" &&
      parsedImageUrl.pathname.includes(`/${cloudName}/image/upload/`) &&
      imagePublicId.startsWith("bartika-jeans/products/");
    const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL
      ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
      : "";
    const fromStorage =
      Boolean(supabaseHost) &&
      parsedImageUrl.hostname === supabaseHost &&
      parsedImageUrl.pathname.startsWith("/storage/v1/object/public/product-images/") &&
      imagePublicId.startsWith("products/");

    if (parsedImageUrl.protocol !== "https:" || (!fromCloudinary && !fromStorage)) {
      return actionFail("صورة المنتج يجب أن تكون من مخزن صور المتجر المخصص");
    }
  }

  const { data, error } = await supabase.rpc("add_product_with_variants", {
    p_name: product.name,
    p_sku: product.sku,
    p_category: product.category || "جينز",
    p_cost_price: product.cost,
    p_sale_price: product.price,
    p_variants: variants,
  });

  if (error) return actionFail(dbMessage(error));

  if (imageUrl && imagePublicId) {
    const productResult =
      data && typeof data === "object" && !Array.isArray(data) ? data : null;
    const productId =
      productResult && typeof productResult.product_id === "string"
        ? productResult.product_id
        : null;

    if (!productId) {
      return actionFail("تم إنشاء المنتج لكن لم يرجع معرّف المنتج لحفظ الصورة");
    }

    const { error: imageError } = await supabase
      .from("products")
      .update({
        image_url: imageUrl,
        image_public_id: imagePublicId,
        name_en: product.name_en || null,
        description_en: product.description_en || null,
      })
      .eq("id", productId);
    if (imageError) {
      return actionFail("تم إنشاء المنتج لكن تعذر حفظ مرجع الصورة: " + imageError.message);
    }
  }

  revalidatePath("/products");
  revalidatePath("/inventory");
  revalidatePath("/pos");
  return { ...actionOk(), message: "تم الحفظ." };
}

const saleSchema = z.object({
  idempotency_key: z.string().uuid(),
  items: z.array(
    z.object({
      variant_id: z.string().uuid(),
      quantity: z.number().int().positive(),
    }),
  ).min(1).max(100),
  payments: z.array(
    z.object({
      method: z.enum(["cash", "instapay", "visa", "store_credit", "loyalty_points"]),
      amount: z.number().finite().positive(),
      reference: z.string().max(120).optional(),
    }),
  ).max(10),
  discount_percent: z.number().finite().min(0).max(100),
  coupon_code: z.string().trim().max(40).optional(),
  customer_phone: z.string().trim().optional(),
  invoice_number: z.number().int().positive().optional(),
  customer_name: z.string().trim().max(120).optional(),
});

export type ApplyCouponResult =
  | { ok: true; code: string; discount: number }
  | { ok: false; error: string };

/**
 * Ask the database whether a coupon may be used on an order of this size, and what it takes off.
 * Read-only: the use is spent when the sale is written, not here.
 */
export async function applyCoupon(code: string, subtotal: number): Promise<ApplyCouponResult> {
  try {
    const { supabase } = await requireUser();
    const { data, error } = await supabase.rpc("validate_coupon", {
      p_code: code,
      p_subtotal: Math.max(0, Number(subtotal) || 0),
    });
    if (error) return { ok: false, error: error.message };
    const result = data as { ok?: boolean; error?: string; code?: string; discount?: number } | null;
    if (!result?.ok) return { ok: false, error: result?.error || "الكود غير صالح." };
    return { ok: true, code: result.code || code.trim().toUpperCase(), discount: Number(result.discount) || 0 };
  } catch {
    return { ok: false, error: "تعذر التحقق من الكود." };
  }
}

export type CheckoutSaleResult =
  | { ok: true; sale: Record<string, unknown> }
  | { ok: false; error: string; sessionExpired?: boolean };

/**
 * POS checkout. Returns a result instead of throwing: in production Next replaces a thrown
 * server action message with a generic digest text, which left the cashier with no idea why
 * the sale failed. A failed sale never touches the cart on the client.
 */
export async function checkoutSale(input: unknown): Promise<CheckoutSaleResult> {
  try {
    // Deliberately not requireUser(): that redirects, and a redirect in the middle of a sale takes
    // the cart off the screen. The session is checked here and the answer comes back as a message
    // the till shows, so the cashier finishes what is on screen and signs in after.
    const { supabase, user, profile } = await getSessionContext();
    if (!user || !profile || !profile.is_active) {
      return {
        ok: false,
        sessionExpired: true,
        error: "انتهت جلسة الدخول على الجهاز. الفاتورة اللي على الشاشة زي ما هي — سجّل الدخول وبعدها اعتمدها.",
      };
    }
    const parsed = saleSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "بيانات الفاتورة غير صحيحة" };

    // The shift stays open until it is closed by hand; open it now so a sale never waits on
    // the cashier remembering. The sales trigger does the same, this just keeps it explicit.
    const { error: sessionError } = await supabase.rpc("ensure_open_cash_session", {});
    if (sessionError) console.error("ensure_open_cash_session failed:", sessionError.message);

    const { data, error } = await supabase.rpc("create_sale", {
      p_idempotency_key: parsed.data.idempotency_key,
      p_items: parsed.data.items,
      p_payments: parsed.data.payments,
      p_discount_percent: parsed.data.discount_percent,
      p_customer_phone: parsed.data.customer_phone || undefined,
      p_invoice_number: parsed.data.invoice_number,
      // The code only; the database decides the amount and spends the use.
      p_coupon_code: parsed.data.coupon_code || undefined,
    });

    if (error) return { ok: false, error: describeSaleError(error.message) };

    // Best effort: store the real customer name. A failure here must never undo or hide a finished sale.
    const name = parsed.data.customer_name;
    const saleId =
      data && typeof data === "object" && !Array.isArray(data) && typeof data.id === "string" ? data.id : "";
    if (name && saleId) {
      const { error: nameError } = await supabase.rpc("set_sale_customer_name", { p_sale_id: saleId, p_name: name });
      if (nameError) console.error("set_sale_customer_name failed:", nameError.message);
    }

    revalidatePath("/");
    revalidatePath("/inventory");
    revalidatePath("/invoices");
    revalidatePath("/customers");
    return {
      ok: true,
      sale: (data && typeof data === "object" && !Array.isArray(data) ? data : {}) as Record<string, unknown>,
    };
  } catch (error) {
    // Let Next's own control-flow errors (redirect/notFound) through untouched.
    const digest = error && typeof error === "object" ? String((error as { digest?: unknown }).digest || "") : "";
    if (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_NOT_FOUND")) throw error;
    console.error("checkoutSale failed:", error);
    return { ok: false, error: describeSaleError(error instanceof Error ? error.message : String(error)) };
  }
}

/**
 * Find the saved name and points balance for a phone number so the POS can autofill the name and
 * show what the customer can spend. Points are read from the signed ledger, the same balance the
 * database checks when the sale is written.
 */
export async function lookupCustomerByPhone(phone: string): Promise<{ name: string; points: number } | null> {
  const { supabase } = await requireUser();
  const value = String(phone || "").trim().slice(0, 30);
  if (value.length < 6) return null;
  const { data } = await supabase.from("customers").select("id,name").eq("phone", value).maybeSingle();
  if (!data) return null;
  const { data: loyalty } = await supabase
    .from("customer_loyalty")
    .select("points")
    .eq("customer_id", data.id)
    .maybeSingle();
  return {
    name: data.name && data.name !== "عميل" ? data.name : "",
    points: Number(loyalty?.points || 0),
  };
}

const managerPermissionKeys = [
  "dashboard.read",
  "sales.read_all",
  "inventory.read",
  "purchases.read",
  "stocktake.read",
  "cash.read_all",
  "expenses.read",
  "customers.read",
  "staff.read",
  "exchanges.read",
  "reports.read",
] as const;

export async function updateManagerPermissions(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const managerId = String(formData.get("manager_id") || "");
  const requested = formData.getAll("permission").map(String);
  const uniquePermissions = [...new Set(requested)];

  if (!z.string().uuid().safeParse(managerId).success) {
    return actionFail("اختر حساب المدير بصورة صحيحة");
  }
  if (uniquePermissions.some((key) => !managerPermissionKeys.includes(key as (typeof managerPermissionKeys)[number]))) {
    return actionFail("توجد صلاحية غير معروفة");
  }

  const { error } = await supabase.rpc("set_manager_permissions", {
    p_manager_id: managerId,
    p_permission_keys: uniquePermissions,
  });
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/staff");
  return { ...actionOk(), message: "تم الحفظ." };
}

export async function addSupplier(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const name = String(formData.get("name") || "").trim();
  const phone = String(formData.get("phone") || "").trim();
  if (name.length < 2) return actionFail("اسم المورد مطلوب");

  const { error } = await supabase.from("suppliers").insert({
    name,
    phone: phone || null,
  });
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/purchases");
  return { ...actionOk(), message: "تم الحفظ." };
}

const purchaseItemSchema = z.object({
  variant_id: z.string().uuid(),
  quantity: z.number().int().positive(),
  unit_cost: z.number().finite().min(0),
});

export async function receivePurchase(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const supplierId = String(formData.get("supplier_id") || "");
  const reference = String(formData.get("reference") || "").trim().slice(0, 120);
  const rawItems = String(formData.get("items_json") || "");
  if (!z.string().uuid().safeParse(supplierId).success) {
    return actionFail("اختر المورد بصورة صحيحة");
  }

  let decodedItems: unknown;
  try {
    decodedItems = JSON.parse(rawItems);
  } catch {
    return actionFail("تفاصيل بنود فاتورة الشراء غير صالحة");
  }

  const parsedItems = z.array(purchaseItemSchema).min(1).max(100).safeParse(decodedItems);
  if (!parsedItems.success) {
    return actionFail("راجع الأصناف والكميات وتكلفة كل قطعة");
  }

  const items = parsedItems.data;
  const variantIds = items.map((item) => item.variant_id);
  if (new Set(variantIds).size !== variantIds.length) {
    return actionFail("لا تكرر نفس المقاس/اللون في أكثر من سطر داخل الفاتورة");
  }

  const { error } = await supabase.rpc("receive_purchase", {
    p_supplier_id: supplierId,
    p_reference: reference,
    p_items: items,
    p_paid: 0,
  });
  if (error) return actionFail(dbMessage(error));

  revalidatePath("/purchases");
  revalidatePath("/inventory");
  revalidatePath("/reports");
  return { ...actionOk(), message: "تم الحفظ." };
}

const exchangeItemInputSchema = z.object({
  sale_item_id: z.string().uuid(),
  quantity: z.number().int().positive(),
  replacement_variant_id: z.union([z.string().uuid(), z.literal("")]),
});

export async function processSaleExchange(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase, profile } = await requireUser();
  if (profile.role !== "admin" && profile.role !== "seller") {
    return actionFail("تنفيذ الاستبدال متاح للأدمن والبائعين فقط");
  }

  const originalSaleId = String(formData.get("original_sale_id") || "");
  const invoiceNumber = String(formData.get("invoice_number") || "");
  const reason = String(formData.get("reason") || "").trim();
  const parsedType = z.enum(["voluntary", "defect", "nonconforming"]).safeParse(
    String(formData.get("exchange_type") || "voluntary"),
  );
  if (!parsedType.success) return actionFail("نوع الاستبدال غير صحيح");
  const exchangeType = parsedType.data;
  const rawItems = String(formData.get("items_json") || "");
  const settlementMethodValue = String(formData.get("settlement_method") || "");
  const settlementReference = String(formData.get("settlement_reference") || "").trim();

  if (!z.string().uuid().safeParse(originalSaleId).success) {
    return actionFail("الفاتورة الأصلية غير صحيحة");
  }
  if (reason.length < 4 || reason.length > 500) {
    return actionFail("اكتب سبب الاستبدال بصورة صحيحة");
  }

  let decodedItems: unknown;
  try {
    decodedItems = JSON.parse(rawItems);
  } catch {
    return actionFail("تفاصيل أصناف الاستبدال غير صالحة");
  }

  const parsedItems = z.array(exchangeItemInputSchema).min(1).max(50).safeParse(decodedItems);
  if (!parsedItems.success) {
    return actionFail("راجع القطع المرتجعة والكميات والبدائل");
  }

  if (new Set(parsedItems.data.map((item) => item.sale_item_id)).size !== parsedItems.data.length) {
    return actionFail("لا تكرر بند الفاتورة نفسه؛ اجمع الكمية في سطر واحد");
  }

  const parsedSettlement = settlementMethodValue
    ? z.enum(["cash", "instapay", "visa", "store_credit"]).safeParse(settlementMethodValue)
    : null;
  if (parsedSettlement && !parsedSettlement.success) return actionFail("طريقة التسوية غير صحيحة");
  const settlementMethod = parsedSettlement ? parsedSettlement.data : null;

  if (
    settlementMethod &&
    settlementMethod !== "cash" &&
    settlementMethod !== "store_credit" &&
    settlementReference.length < 3
  ) {
    return actionFail("أدخل مرجع التحويل أو الفيزا لتوثيق التسوية");
  }

  const { error } = await supabase.rpc("process_sale_exchange", {
    p_original_sale_id: originalSaleId,
    p_reason: reason,
    p_exchange_type: exchangeType,
    p_items: parsedItems.data,
    p_settlement_method: settlementMethod ?? undefined,
    p_settlement_reference: settlementReference || undefined,
  });
  if (error) return actionFail(dbMessage(error));

  revalidatePath("/exchanges");
  revalidatePath("/inventory");
  revalidatePath("/invoices");
  revalidatePath("/cash");
  revalidatePath("/reports");

  redirect(`/exchanges?invoice=${encodeURIComponent(invoiceNumber)}&success=1`);
}

// Cancelling an invoice keeps its number and its row, and reverses everything the sale did:
// stock, money, store credit, loyalty points and the coupon use. The reversal itself lives in one
// database function (0115) so the till offline and the website run the same code.
export async function cancelSale(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const saleId = String(formData.get("sale_id") || "");
  const reason = String(formData.get("reason") || "").trim();
  const refundMethodValue = String(formData.get("refund_method") || "");

  if (!z.string().uuid().safeParse(saleId).success) return actionFail("الفاتورة غير صحيحة");
  if (reason.length < 4 || reason.length > 500) return actionFail("اكتب سبب الإلغاء بصورة صحيحة");

  const parsedMethod = refundMethodValue
    ? z.enum(["cash", "instapay", "visa", "store_credit"]).safeParse(refundMethodValue)
    : null;
  if (parsedMethod && !parsedMethod.success) return actionFail("طريقة رد المبلغ غير صحيحة");

  const { error } = await supabase.rpc("cancel_sale", {
    p_sale_id: saleId,
    p_reason: reason,
    p_refund_method: parsedMethod ? parsedMethod.data : undefined,
  });
  if (error) return actionFail(dbMessage(error));

  revalidatePath("/invoices");
  revalidatePath("/invoices/" + saleId);
  revalidatePath("/inventory");
  revalidatePath("/cash");
  revalidatePath("/customers");
  revalidatePath("/reports");
  revalidatePath("/dashboard");
  return actionOk();
}

const customerInputSchema = z.object({
  name: z.string().trim().min(2).max(160),
  phone: z.string().trim().max(30),
  email: z.union([z.literal(""), z.string().email().max(160)]),
  address: z.string().trim().max(300),
  notes: z.string().trim().max(1000),
  credit_limit: z.coerce.number().finite().min(0).max(100000000),
});

export async function addCustomer(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = customerInputSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionFail("راجع بيانات العميل وحد الائتمان");

  const values = parsed.data;
  // One call: the file and its credit limit are written in a single transaction, so a
  // failure cannot leave a customer behind without the limit that was asked for.
  const { error } = await supabase.rpc("create_customer", {
    p_name: values.name,
    p_phone: values.phone || null,
    p_email: values.email || null,
    p_address: values.address || null,
    p_notes: values.notes || null,
    p_credit_limit: values.credit_limit,
  });
  if (error) return actionFail(dbMessage(error));

  revalidatePath("/customers");
  return actionOk();
}

export async function updateCustomerCreditLimit(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const customerId = String(formData.get("customer_id") || "");
  const creditLimit = Number(formData.get("credit_limit"));

  if (!z.string().uuid().safeParse(customerId).success) {
    return actionFail("ملف العميل غير صحيح");
  }
  if (!Number.isFinite(creditLimit) || creditLimit < 0 || creditLimit > 100000000) {
    return actionFail("حد الائتمان غير صحيح");
  }

  // One call: the balance check and the write share a transaction and a row lock, so a sale
  // cannot move the outstanding balance between them.
  const { error } = await supabase.rpc("set_customer_credit_limit", {
    p_customer_id: customerId,
    p_credit_limit: creditLimit,
  });
  if (error) return actionFail(dbMessage(error));

  revalidatePath("/customers");
  revalidatePath("/customers/" + customerId);
  return actionOk();
}

export async function collectSaleDue(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase, profile } = await requireUser();
  if (profile.role !== "admin" && profile.role !== "seller") {
    return actionFail("تحصيل الأرصدة متاح للأدمن والبائعين فقط");
  }

  const saleId = String(formData.get("sale_id") || "");
  const amount = Number(formData.get("amount"));
  const parsedMethod = z.enum(["cash", "instapay", "visa"]).safeParse(
    String(formData.get("method") || ""),
  );
  if (!parsedMethod.success) return actionFail("طريقة التحصيل غير صحيحة");
  const method = parsedMethod.data;
  const reference = String(formData.get("reference") || "").trim();
  const idempotencyKey = String(formData.get("idempotency_key") || "");

  if (!z.string().uuid().safeParse(saleId).success) {
    return actionFail("الفاتورة غير صحيحة");
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return actionFail("مبلغ التحصيل غير صحيح");
  }
  if (!z.string().uuid().safeParse(idempotencyKey).success) {
    return actionFail("معرّف التحصيل غير صالح؛ حدّث الصفحة وأعد المحاولة");
  }
  if (method !== "cash" && reference.length < 3) {
    return actionFail("مرجع التحويل أو الفيزا مطلوب");
  }

  const { error } = await supabase.rpc("collect_sale_due", {
    p_sale_id: saleId,
    p_amount: amount,
    p_method: method,
    p_reference: reference,
    p_idempotency_key: idempotencyKey,
  });
  if (error) return actionFail(dbMessage(error));

  revalidatePath("/customers");
  revalidatePath("/invoices");
  revalidatePath("/cash");
  revalidatePath("/reports");
  return actionOk();
}

export async function recordSupplierPayment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const invoiceId = String(formData.get("purchase_invoice_id") || "");
  const amount = Number(formData.get("amount"));
  const method = z.enum(["cash", "instapay", "visa"]).parse(
    String(formData.get("method") || ""),
  );
  const reference = String(formData.get("reference") || "").trim();
  const cashSessionId = String(formData.get("cash_session_id") || "").trim();
  const idempotencyKey = String(formData.get("idempotency_key") || "");

  if (!z.string().uuid().safeParse(invoiceId).success) {
    return actionFail("فاتورة المورد غير صحيحة");
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return actionFail("قيمة السداد غير صحيحة");
  }
  if (!z.string().uuid().safeParse(idempotencyKey).success) {
    return actionFail("معرّف السداد غير صالح؛ حدّث الصفحة وأعد المحاولة");
  }
  if (method !== "cash" && reference.length < 3) {
    return actionFail("مرجع التحويل أو الفيزا مطلوب");
  }
  if (cashSessionId && (!z.string().uuid().safeParse(cashSessionId).success || method !== "cash")) {
    return actionFail("اختيار درج الكاش غير صالح");
  }

  const { error } = await supabase.rpc("record_supplier_payment", {
    p_purchase_invoice_id: invoiceId,
    p_amount: amount,
    p_method: method,
    p_reference: reference,
    ...(cashSessionId ? { p_cash_session_id: cashSessionId } : {}),
    p_idempotency_key: idempotencyKey,
  });
  if (error) return actionFail(dbMessage(error));

  revalidatePath("/purchases");
  revalidatePath("/cash");
  revalidatePath("/reports");
  return { ...actionOk(), message: "تم الحفظ." };
}

export async function createOnlineOrder(formData: FormData) {
  const supabase = await createClient();
  const customerName = String(formData.get("customer_name") || "").trim();
  const customerPhone = String(formData.get("customer_phone") || "").trim();
  const deliveryMethod = z.enum(["delivery", "pickup"]).parse(
    String(formData.get("delivery_method") || ""),
  );
  const paymentPreference = z.enum(["cod", "instapay", "visa", "pickup_cash"]).parse(
    String(formData.get("payment_preference") || ""),
  );
  const address = String(formData.get("delivery_address") || "").trim();
  const shippingZoneRaw = String(formData.get("shipping_zone_id") || "").trim();
  const shippingZoneId = deliveryMethod === "delivery" ? shippingZoneRaw : null;
  const notes = String(formData.get("customer_notes") || "").trim();
  const deliveryLocation = deliveryMethod === "delivery"
    ? normalizeDeliveryLocation(
        formData.get("delivery_lat"),
        formData.get("delivery_lng"),
        formData.get("delivery_location_url"),
      )
    : { lat: null, lng: null, url: null };
  const rawItems = String(formData.get("items_json") || "[]");
  const idempotencyKey = String(formData.get("idempotency_key") || "");

  if (customerName.length < 2 || customerName.length > 160) {
    redirect("/shop/cart?error=" + encodeURIComponent("أدخل اسمًا صحيحًا"));
  }
  if (!z.string().uuid().safeParse(idempotencyKey).success) {
    redirect("/shop/cart?error=" + encodeURIComponent("تعذر إنشاء رقم الطلب؛ حدّث الصفحة وحاول مرة أخرى"));
  }
  if (deliveryMethod === "delivery") {
    if (address.length < 5) redirect("/shop/cart?error=" + encodeURIComponent("عنوان التوصيل مطلوب"));
    if (!z.string().uuid().safeParse(shippingZoneId).success) {
      redirect("/shop/cart?error=" + encodeURIComponent("اختر منطقة التوصيل"));
    }
    if (paymentPreference === "pickup_cash") {
      redirect("/shop/cart?error=" + encodeURIComponent("طريقة الدفع النقدي عند الفرع لا تتوافق مع التوصيل"));
    }
  } else if (paymentPreference === "cod") {
    redirect("/shop/cart?error=" + encodeURIComponent("اختر الدفع نقدًا عند الاستلام من الفرع"));
  }

  const itemsSchema = z.array(z.object({
    variant_id: z.string().uuid(),
    quantity: z.number().int().min(1).max(10),
  })).min(1).max(20);
  let raw: unknown;
  try { raw = JSON.parse(rawItems); } catch { redirect("/shop/cart?error=" + encodeURIComponent("بيانات السلة غير صحيحة")); }
  const parsedItems = itemsSchema.safeParse(raw);
  if (!parsedItems.success) redirect("/shop/cart?error=" + encodeURIComponent("راجع أصناف وكميات الطلب"));

  const { data, error } = await supabase.rpc("create_online_order", {
    p_customer_name: customerName,
    p_customer_phone: customerPhone,
    p_delivery_method: deliveryMethod,
    p_delivery_address: address,
    p_customer_notes: notes,
    p_items: parsedItems.data,
    p_idempotency_key: idempotencyKey,
    p_shipping_zone_id: shippingZoneId,
    p_payment_preference: paymentPreference,
  });
  if (error) redirect("/shop/cart?error=" + encodeURIComponent(error.message));

  const result = data as { order_number?: number; total?: number; shipping_amount?: number };
  if (!result?.order_number) redirect("/shop/cart?error=" + encodeURIComponent("تم إرسال الطلب لكن تعذر قراءة رقم الطلب"));

  // Deposit + delivery location + customer link. Best effort: if the additive SQL
  // (0049) has not been run yet the order still exists and the page keeps working.
  let depositPercent = 0;
  let depositMinimum = 0;
  let depositRequired = 0;
  try {
    const { data: checkoutSettings } = await supabase
      .rpc("get_public_checkout_settings")
      .maybeSingle();
    depositPercent = Number(
      (checkoutSettings as { deposit_percent?: number } | null)?.deposit_percent || 0,
    );
    depositMinimum = Number(
      (checkoutSettings as { deposit_minimum?: number } | null)?.deposit_minimum || 0,
    );
    depositRequired = computeDeposit(Number(result.total || 0), depositPercent, depositMinimum);
  } catch {
    depositPercent = 0;
    depositRequired = 0;
  }

  try {
    const { data: attached, error: attachError } = await supabase.rpc("attach_online_order_details", {
      p_idempotency_key: idempotencyKey,
      p_lat: deliveryLocation.lat,
      p_lng: deliveryLocation.lng,
      p_location_url: deliveryLocation.url,
      p_deposit_reference: null,
      p_deposit_proof_url: null,
    });
    if (!attachError && attached) {
      const info = attached as { deposit_percent?: number; deposit_required?: number };
      depositPercent = Number(info.deposit_percent || depositPercent);
      depositRequired = Number(info.deposit_required || depositRequired);
    }
  } catch {
    // Column/function not deployed yet: keep the values computed above.
  }

  const params = new URLSearchParams({ order: String(result.order_number) });
  if (depositRequired > 0) {
    params.set("dep", depositRequired.toFixed(2));
    params.set("pct", String(depositPercent));
    params.set("tot", Number(result.total || 0).toFixed(2));
    params.set("key", idempotencyKey);
  }
  redirect("/shop/confirmation?" + params.toString());
}

/**
 * Public: the customer sends the deposit transfer reference and/or a receipt photo.
 * Keyed by the order's idempotency key (the capability printed on the confirmation page),
 * and only accepted while the order is pending and unpaid.
 */
/**
 * Public: signature for a browser-direct upload of the deposit receipt.
 * The file goes from the customer's browser straight to Cloudinary as a private
 * (authenticated) asset; the server only signs the exact public id for this order.
 */
export type DepositProofUpload =
  | {
      ok: true;
      cloudName: string;
      apiKey: string;
      timestamp: string;
      publicId: string;
      signature: string;
      params: Record<string, string>;
    }
  | { ok: false; message: string };

export async function signDepositProofUpload(
  orderKey: string,
  ext: string,
): Promise<DepositProofUpload> {
  const env = cloudinaryEnv();
  if (!env) {
    return { ok: false, message: "رفع الصور غير مهيأ على السيرفر؛ أدخل رقم التحويل فقط" };
  }
  if (!z.string().uuid().safeParse(orderKey).success) {
    return { ok: false, message: "رابط الطلب غير صالح" };
  }
  const clean = ext === "png" ? "png" : ext === "webp" ? "webp" : "jpg";
  const publicId = `${PROOFS_FOLDER}/deposit-${orderKey}.${clean}`;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const { signature, params } = signPrivateUpload(env, {
    publicId,
    timestamp,
    folderMode: env.folderMode,
    folder: PROOFS_FOLDER,
  });
  return { ok: true, cloudName: env.cloudName, apiKey: env.apiKey, timestamp, publicId, signature, params };
}

export async function submitOnlineOrderDeposit(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const supabase = await createClient();
  const idempotencyKey = String(formData.get("idempotency_key") || "").trim();
  const orderNumber = String(formData.get("order_number") || "").trim();
  const reference = String(formData.get("deposit_reference") || "").trim();
  const file = formData.get("deposit_proof");

  if (!z.string().uuid().safeParse(idempotencyKey).success) {
    return actionFail("رابط الطلب غير صالح؛ افتح صفحة التأكيد من جديد");
  }
  if (reference.length > 120) return actionFail("مرجع التحويل طويل جدًا");
  const hasFile = file instanceof File && file.size > 0;
  if (reference.length < 3 && !hasFile) {
    return actionFail("أدخل رقم عملية التحويل أو أرفق صورة الإيصال");
  }

  let proofUrl: string | null = null;
  let proofFailed = false;
  const uploadedProofId = String(formData.get("deposit_proof_id") || "").trim();
  if (uploadedProofId) {
    const expected = new RegExp(`^${PROOFS_FOLDER}/deposit-${idempotencyKey}(\\.(jpg|png|webp))?$`);
    if (!expected.test(uploadedProofId)) return actionFail("ملف الإيصال غير صحيح؛ أعد رفعه");
    proofUrl = "cld:" + uploadedProofId;
  } else if (hasFile) {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) return actionFail("إيصال التحويل يجب أن يكون صورة JPG أو PNG أو WEBP");
    if (file.size > 3 * 1024 * 1024) return actionFail("حجم صورة الإيصال يجب أن يكون أقل من 3 ميجابايت");
    const env = cloudinaryEnv();
    if (!env) return actionFail("رفع الصور غير مهيأ على السيرفر؛ أدخل رقم عملية التحويل فقط");
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    try {
      const uploaded = await uploadPrivateFile(env, {
        name: `deposit-${idempotencyKey}.${ext}`,
        bytes: Buffer.from(await file.arrayBuffer()),
        mime: file.type,
        folder: PROOFS_FOLDER,
      });
      proofUrl = "cld:" + uploaded.publicId;
    } catch {
      // The reference below still has to reach the shop: a failed photo must not lose the transfer number.
      proofFailed = true;
    }
  }

  const declaredRaw = String(formData.get("deposit_declared") || "").trim();
  const declared = declaredRaw ? Number(declaredRaw) : null;
  if (declared !== null && (!Number.isFinite(declared) || declared <= 0)) {
    return actionFail("المبلغ اللي هتحوله غير صحيح");
  }
  const { error } = await supabase.rpc("attach_online_order_details", {
    p_idempotency_key: idempotencyKey,
    p_lat: null,
    p_lng: null,
    p_location_url: null,
    p_deposit_reference: reference || null,
    p_deposit_proof_url: proofUrl,
    p_deposit_declared: declared,
  });
  if (error) return actionFail(dbMessage(error));

  const params = new URLSearchParams({ order: orderNumber, key: idempotencyKey, submitted: "1" });
  if (proofFailed) params.set("proof", "0");
  redirect("/shop/confirmation?" + params.toString());
}

/** Admin: the deposit arrived. Records it in the payment ledger and marks it confirmed. */
export async function confirmOnlineOrderDeposit(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const orderId = String(formData.get("order_id") || "");
  const method = z.enum(["cash", "instapay", "visa"]).parse(String(formData.get("method") || "instapay"));
  const reference = String(formData.get("reference") || "").trim();
  const idempotencyKey = String(formData.get("idempotency_key") || "");
  if (!z.string().uuid().safeParse(orderId).success) return actionFail("رقم الطلب غير صحيح");
  if (!z.string().uuid().safeParse(idempotencyKey).success) return actionFail("معرف التأكيد غير صالح");

  const receivedRaw = String(formData.get("received_amount") || "").trim();
  const received = receivedRaw ? Number(receivedRaw) : null;
  if (received !== null && (!Number.isFinite(received) || received <= 0)) {
    return actionFail("المبلغ المستلم غير صحيح");
  }
  const { error } = await supabase.rpc("confirm_online_order_deposit", {
    p_order_id: orderId,
    p_method: method,
    p_reference: reference,
    p_idempotency_key: idempotencyKey,
    p_amount: received,
  });
  if (error) return actionFail(dbMessage(error));

  revalidatePath("/online-orders");
  revalidatePath("/customers");
  revalidatePath("/reports");
  revalidatePath("/cash");
  return actionOk();
}

export async function setOnlineOrderStatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const orderId = String(formData.get("order_id") || "");
  const status = z.enum(["confirmed", "cancelled", "fulfilled"]).parse(
    String(formData.get("status") || ""),
  );
  if (!z.string().uuid().safeParse(orderId).success) return actionFail("رقم الطلب غير صحيح");
  const { error } = await supabase.rpc("set_online_order_status", {
    p_order_id: orderId,
    p_status: status,
  });
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/online-orders");
  revalidatePath("/shop");
  revalidatePath("/inventory");
  revalidatePath("/invoices");
  revalidatePath("/customers");
  revalidatePath("/reports");
  revalidatePath("/cash");
  return {
    ...actionOk(),
    message:
      status === "confirmed"
        ? "تم تأكيد الطلب."
        : status === "cancelled"
          ? "تم إلغاء الطلب وإرجاع الكمية للحجز."
          : "تم تسجيل تسليم الطلب.",
  };
}

/**
 * Admin hands the order over: sets the final price and an order-level discount (cash amount or
 * percentage), collects whatever is still due, and issues the final sale invoice in one step.
 */
export async function fulfillOnlineOrder(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const orderId = String(formData.get("order_id") || "");
  if (!z.string().uuid().safeParse(orderId).success) return actionFail("رقم الطلب غير صحيح");

  const priceRaw = String(formData.get("price") || "").trim();
  const discountType = z.enum(["amount", "percent"]).parse(String(formData.get("discount_type") || "amount"));
  const discountValue = Number(formData.get("discount_value") || 0);
  const collectAmount = Number(formData.get("collect_amount") || 0);
  const collectMethod = z.enum(["cash", "instapay", "visa"]).parse(String(formData.get("collect_method") || "cash"));
  const collectReference = String(formData.get("collect_reference") || "").trim();

  if (!Number.isFinite(discountValue) || discountValue < 0) return actionFail("قيمة الخصم غير صحيحة");
  if (!Number.isFinite(collectAmount) || collectAmount < 0) return actionFail("مبلغ التحصيل غير صحيح");

  const price = priceRaw ? Number(priceRaw) : null;
  if (price !== null && (!Number.isFinite(price) || price < 0)) return actionFail("سعر البيع غير صحيح");

  const { error } = await supabase.rpc("fulfill_online_order", {
    p_order_id: orderId,
    p_price_override: price,
    p_discount_amount: discountType === "amount" ? discountValue : 0,
    p_discount_percent: discountType === "percent" ? discountValue : 0,
    p_collect_amount: collectAmount,
    p_collect_method: collectMethod,
    p_collect_reference: collectReference || null,
  });
  if (error) return actionFail(dbMessage(error));

  revalidatePath("/online-orders");
  revalidatePath("/shop");
  revalidatePath("/inventory");
  revalidatePath("/invoices");
  revalidatePath("/customers");
  revalidatePath("/reports");
  revalidatePath("/cash");
  return actionOk();
}

export async function recordOnlineOrderPayment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const orderId = String(formData.get("order_id") || "");
  const amount = Number(formData.get("amount"));
  const method = z.enum(["cash", "instapay", "visa"]).parse(String(formData.get("method") || ""));
  const reference = String(formData.get("reference") || "").trim();
  const cashSessionId = String(formData.get("cash_session_id") || "").trim();
  const idempotencyKey = String(formData.get("idempotency_key") || "");

  if (!z.string().uuid().safeParse(orderId).success) return actionFail("رقم الطلب غير صحيح");
  if (!Number.isFinite(amount) || amount <= 0) return actionFail("قيمة التحصيل غير صحيحة");
  if (!z.string().uuid().safeParse(idempotencyKey).success) return actionFail("معرف التحصيل غير صالح");
  if (method !== "cash" && reference.length < 3) return actionFail("مرجع التحويل أو الفيزا مطلوب");
  if (cashSessionId && (!z.string().uuid().safeParse(cashSessionId).success || method !== "cash")) {
    return actionFail("درج النقدية المحدد غير صالح");
  }
  if (method === "cash" && !cashSessionId) {
    return actionFail("اختر وردية مفتوحة أولًا: تحصيل النقدية لازم يكون مرتبط بدرج");
  }

  const { error } = await supabase.rpc("record_online_order_payment", {
    p_order_id: orderId,
    p_amount: amount,
    p_method: method,
    p_reference: reference,
    ...(cashSessionId ? { p_cash_session_id: cashSessionId } : {}),
    p_idempotency_key: idempotencyKey,
  });
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/online-orders");
  revalidatePath("/cash");
  revalidatePath("/reports");
  return actionOk();
}

export async function recordOnlineOrderRefund(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const orderId = String(formData.get("order_id") || "");
  const amount = Number(formData.get("amount"));
  const method = z.enum(["cash", "instapay", "visa"]).parse(String(formData.get("method") || ""));
  const reference = String(formData.get("reference") || "").trim();
  const cashSessionId = String(formData.get("cash_session_id") || "").trim();
  const idempotencyKey = String(formData.get("idempotency_key") || "");

  if (!z.string().uuid().safeParse(orderId).success) return actionFail("رقم الطلب غير صحيح");
  if (!Number.isFinite(amount) || amount <= 0) return actionFail("قيمة الرد غير صحيحة");
  if (!z.string().uuid().safeParse(idempotencyKey).success) return actionFail("معرف الرد غير صالح");
  if (method !== "cash" && reference.length < 3) return actionFail("مرجع رد التحويل مطلوب");
  if (cashSessionId && (!z.string().uuid().safeParse(cashSessionId).success || method !== "cash")) {
    return actionFail("درج النقدية المحدد غير صالح");
  }
  if (method === "cash" && !cashSessionId) {
    return actionFail("اختر وردية مفتوحة أولًا: رد النقدية لازم يكون مرتبط بدرج");
  }

  const { error } = await supabase.rpc("record_online_order_refund", {
    p_order_id: orderId,
    p_amount: amount,
    p_method: method,
    p_reference: reference,
    ...(cashSessionId ? { p_cash_session_id: cashSessionId } : {}),
    p_idempotency_key: idempotencyKey,
  });
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/online-orders");
  revalidatePath("/cash");
  revalidatePath("/reports");
  return actionOk();
}

export async function startStocktake(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.rpc("start_stocktake", {
    p_notes: String(formData.get("notes") || ""),
  });
  if (error) return actionFail(dbMessage(error));
  redirect("/stocktake/" + data);
}

export async function setStocktakeCount(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const stocktakeId = String(formData.get("stocktake_id"));
  const { error } = await supabase.rpc("set_stocktake_count", {
    p_stocktake_id: stocktakeId,
    p_variant_id: String(formData.get("variant_id")),
    p_actual_quantity: Number(formData.get("actual_quantity")),
    p_reason: String(formData.get("reason") || ""),
  });
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/stocktake/" + stocktakeId);
  return actionOk();
}

export async function approveStocktake(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("stocktake_id"));
  const { error } = await supabase.rpc("approve_stocktake", {
    p_stocktake_id: id,
  });
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/stocktake");
  revalidatePath("/inventory");
  return { ...actionOk(), message: "تم اعتماد الجرد وتحديث المخزون." };
}

export async function openCashSession(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireUser();
  try {
    const openingCash = Number(formData.get("opening_cash") || 0);
    if (!Number.isFinite(openingCash) || openingCash < 0) return actionFail("رصيد بداية الوردية غير صحيح");
    const { error } = await supabase.rpc("open_cash_session", { p_opening_cash: openingCash });
    if (error) return actionFail(dbMessage(error));
    revalidatePath("/cash");
    revalidatePath("/dashboard");
    return { ...actionOk(), message: "تم فتح الوردية." };
  } catch (e) { return actionError(e); }
}

export async function closeCashSession(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireUser();
  try {
    const countedCash = Number(formData.get("counted_cash"));
    if (!Number.isFinite(countedCash) || countedCash < 0) return actionFail("النقدية الفعلية غير صحيحة");
    const { error } = await supabase.rpc("close_cash_session", {
      p_session_id: String(formData.get("session_id")),
      p_counted_cash: countedCash,
    });
    if (error) return actionFail(dbMessage(error));
    revalidatePath("/cash");
    revalidatePath("/dashboard");
    return { ...actionOk(), message: "تم إغلاق الوردية." };
  } catch (e) { return actionError(e); }
}

export async function addExpense(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  try {
    const cashSessionValue = String(formData.get("cash_session_id") || "").trim();
    const cashSessionId = cashSessionValue || null;
    const method = z.enum(["cash", "instapay", "visa"]).parse(String(formData.get("method") || "cash"));
    if (cashSessionId && !z.string().uuid().safeParse(cashSessionId).success) return actionFail("اختيار الوردية غير صحيح");
    if (cashSessionId && method !== "cash") return actionFail("لا يمكن ربط مصروف InstaPay أو الفيزا بدرج الكاش");
    const common = {
      p_category: String(formData.get("category") || "").trim(),
      p_description: String(formData.get("description") || "").trim(),
      p_amount: Number(formData.get("amount")),
      p_method: method,
    };
    const result = cashSessionId
      ? await supabase.rpc("add_expense", { ...common, p_cash_session_id: cashSessionId })
      : await supabase.rpc("add_expense", common);
    if (result.error) return actionFail(dbMessage(result.error));
    revalidatePath("/cash");
    revalidatePath("/reports");
    return { ...actionOk(), message: "تم حفظ المصروف." };
  } catch (e) { return actionError(e); }
}

export async function addShippingCompany(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const name = String(formData.get("name") || "").trim();
  const phone = String(formData.get("contact_phone") || "").trim();
  const trackingTemplate = String(formData.get("tracking_url_template") || "").trim();
  if (name.length < 2 || name.length > 120) return actionFail("اسم شركة الشحن غير صحيح");
  if (phone.length > 30 || trackingTemplate.length > 500) return actionFail("راجع بيانات التواصل أو رابط التتبع");
  if (trackingTemplate && !/^https:\/\//i.test(trackingTemplate)) {
    return actionFail("رابط التتبع يجب أن يبدأ بـ https://");
  }
  const { error } = await supabase.from("shipping_companies").insert({
    name,
    contact_phone: phone || null,
    tracking_url_template: trackingTemplate || null,
    is_active: true,
  });
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/shipping");
  revalidatePath("/shop");
  return { ...actionOk(), message: "تم الحفظ." };
}

export async function addShippingZone(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const companyId = String(formData.get("company_id") || "");
  const name = String(formData.get("name") || "").trim();
  const fee = Number(formData.get("fee"));
  const freeRaw = String(formData.get("free_shipping_threshold") || "").trim();
  const freeThreshold = freeRaw ? Number(freeRaw) : null;
  const sortOrder = Number(formData.get("sort_order") || 0);
  if (!z.string().uuid().safeParse(companyId).success) return actionFail("اختر شركة شحن صحيحة");
  if (name.length < 2 || name.length > 120) return actionFail("اسم المنطقة غير صحيح");
  if (!Number.isFinite(fee) || fee < 0) return actionFail("رسوم الشحن غير صحيحة");
  if (freeThreshold !== null && (!Number.isFinite(freeThreshold) || freeThreshold < 0)) {
    return actionFail("حد الشحن المجاني غير صحيح");
  }
  const { error } = await supabase.from("shipping_zones").insert({
    company_id: companyId,
    name,
    fee,
    free_shipping_threshold: freeThreshold,
    sort_order: Number.isFinite(sortOrder) ? sortOrder : 0,
    is_active: true,
  });
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/shipping");
  revalidatePath("/shop");
  return { ...actionOk(), message: "تم الحفظ." };
}

export async function updateShippingZone(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const zoneId = String(formData.get("zone_id") || "");
  const name = String(formData.get("name") || "").trim();
  const fee = Number(formData.get("fee"));
  const freeRaw = String(formData.get("free_shipping_threshold") || "").trim();
  const freeThreshold = freeRaw ? Number(freeRaw) : null;
  const active = String(formData.get("is_active") || "true") === "true";
  if (!z.string().uuid().safeParse(zoneId).success) return actionFail("منطقة الشحن غير صحيحة");
  if (name.length < 2 || name.length > 120 || !Number.isFinite(fee) || fee < 0) {
    return actionFail("راجع اسم المنطقة ورسوم الشحن");
  }
  if (freeThreshold !== null && (!Number.isFinite(freeThreshold) || freeThreshold < 0)) {
    return actionFail("حد الشحن المجاني غير صحيح");
  }
  const { error } = await supabase.from("shipping_zones").update({
    name,
    fee,
    free_shipping_threshold: freeThreshold,
    is_active: active,
  }).eq("id", zoneId);
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/shipping");
  revalidatePath("/shop");
  return { ...actionOk(), message: "تم الحفظ." };
}

export async function setShippingCompanyActive(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const companyId = String(formData.get("company_id") || "");
  const active = String(formData.get("is_active") || "false") === "true";
  if (!z.string().uuid().safeParse(companyId).success) return actionFail("شركة الشحن غير صحيحة");
  const { error } = await supabase.from("shipping_companies").update({ is_active: active }).eq("id", companyId);
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/shipping");
  revalidatePath("/shop");
  return { ...actionOk(), message: "تم الحفظ." };
}

const productEditSchema = z.object({
  product_id: z.string().uuid(),
  name: z.string().trim().min(2).max(160),
  sku: z.string().trim().min(2).max(80),
  category: z.string().trim().max(80),
  // Cost is what makes the profit reports possible: with a zero cost the reports return a null
  // profit for every line that touches the product, so the owner sees no margin at all.
  cost: z.coerce.number().finite().positive("سعر التكلفة مطلوب لحساب الربح"),
  price: z.coerce.number().finite().positive(),
  variants_json: z.string().min(2),
});

const variantEditSchema = z.object({
  id: z.string().uuid(),
  barcode: z.string().trim().min(1).max(64),
  size: z.string().trim().max(40),
  color: z.string().trim().max(60),
  availability: z.enum(["available", "storage", "out"]).default("available"),
});

/** Edit a model: name, SKU, category, prices and each variant's barcode/size/color. Stock quantities are not touched. */
export async function updateProduct(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = productEditSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionFail("راجع بيانات المنتج والسعر");
  const p = parsed.data;

  let decoded: unknown;
  try {
    decoded = JSON.parse(p.variants_json);
  } catch {
    return actionFail("بيانات المقاسات غير صالحة");
  }
  const variants = z.array(variantEditSchema).min(1).max(100).safeParse(decoded);
  if (!variants.success) return actionFail("راجع الباركود والمقاس واللون");

  const barcodes = variants.data.map((v) => v.barcode.toLocaleLowerCase("en"));
  if (new Set(barcodes).size !== barcodes.length) return actionFail("لا يمكن تكرار الباركود داخل المنتج");
  const combos = variants.data.map(
    (v) => `${v.size.normalize("NFKC").toLocaleLowerCase("ar")}::${v.color.normalize("NFKC").toLocaleLowerCase("ar")}`,
  );
  if (new Set(combos).size !== combos.length) return actionFail("لا يمكن تكرار نفس المقاس واللون");

  const { error: pe } = await supabase
    .from("products")
    .update({ name: p.name, sku: p.sku, category: p.category || "جينز", sale_price: p.price })
    .eq("id", p.product_id);
  if (pe) return actionFail(pe.code === "23505" ? "كود SKU مستخدم لمنتج آخر" : pe.message);

  const { error: ce } = await supabase
    .from("product_costs")
    .upsert({ product_id: p.product_id, cost_price: p.cost }, { onConflict: "product_id" });
  if (ce) return actionFail(ce.message);

  for (const v of variants.data) {
    const { error } = await supabase
      .from("product_variants")
      .update({ barcode: v.barcode, size: v.size || null, color: v.color || null, availability: v.availability })
      .eq("id", v.id)
      .eq("product_id", p.product_id);
    if (error) return actionFail(error.code === "23505" ? `الباركود ${v.barcode} مستخدم في صنف آخر` : error.message);
  }

  revalidatePath("/products");
  revalidatePath("/inventory");
  revalidatePath("/pos");
  revalidatePath("/shop");
  return { ...actionOk(), message: "تم حفظ المنتج." };
}

const variantAddSchema = z.object({
  size: z.string().trim().max(40),
  color: z.string().trim().max(60),
  barcode: z.string().trim().max(64),
  opening_quantity: z.coerce.number().int().min(0),
  availability: z.enum(["available", "storage", "out"]).default("available"),
});

/**
 * Reserve a block of real invoice numbers for this device while it is online, so an offline
 * sale can print its final number (migration 0052). Admin only, enforced in SQL.
 */
export async function reserveInvoiceBlock(deviceCode: string, size = 500): Promise<{ ok: boolean; block?: { device_code: string; from_no: number; to_no: number; next_no: number }; error?: string }> {
  try {
    const { supabase } = await requireAdmin();
    const code = String(deviceCode || "A").trim().slice(0, 20) || "A";
    const { data, error } = await supabase.rpc("reserve_invoice_block", { p_device_code: code, p_size: size });
    if (error) return { ok: false, error: error.message };
    const row = (data || {}) as Record<string, unknown>;
    return {
      ok: true,
      block: {
        device_code: String(row.device_code || code),
        from_no: Number(row.from_no) || 0,
        to_no: Number(row.to_no) || 0,
        next_no: Number(row.next_no) || 0,
      },
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "تعذر حجز أرقام الفواتير" };
  }
}

/** Add new size/color variants to an existing product. Existing variants are never changed or removed here. */
export async function addProductVariants(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const productId = String(formData.get("product_id") || "");
  if (!z.string().uuid().safeParse(productId).success) return actionFail("المنتج غير صحيح");

  let decoded: unknown;
  try {
    decoded = JSON.parse(String(formData.get("variants_json") || ""));
  } catch {
    return actionFail("بيانات المقاسات والألوان غير صالحة");
  }
  const parsed = z.array(variantAddSchema).min(1).max(50).safeParse(decoded);
  if (!parsed.success) return actionFail("راجع المقاس واللون والباركود والكمية");

  const lines = parsed.data.filter((line) => line.size || line.color || line.barcode);
  if (!lines.length) return actionFail("أضف مقاسًا أو لونًا واحدًا على الأقل");

  const { error } = await supabase.rpc("add_product_variants", {
    p_product_id: productId,
    p_variants: lines,
  });
  if (error) return actionFail(error.code === "23505" ? "الباركود مستخدم في صنف آخر" : error.message);

  revalidatePath("/products");
  revalidatePath(`/products/${productId}`);
  revalidatePath("/inventory");
  revalidatePath("/pos");
  revalidatePath("/shop");
  return { ...actionOk(), message: "تمت إضافة المقاسات." };
}

/** "Delete" a model: it is archived (is_active=false) so it leaves the POS and shop, while old invoices keep working. */
export async function setProductActive(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("product_id") || "");
  const active = String(formData.get("active") || "") === "true";
  if (!z.string().uuid().safeParse(id).success) return actionFail("المنتج غير صحيح");
  const { error } = await supabase.from("products").update({ is_active: active }).eq("id", id);
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/products");
  revalidatePath("/inventory");
  revalidatePath("/pos");
  revalidatePath("/shop");
  return { ...actionOk(), message: "تم تحديث حالة المنتج." };
}

/** Quick stock in (positive) or correction (negative) for one size/color, through the ledger. */
export async function adjustStock(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const variantId = String(formData.get("variant_id") || "");
  const delta = Number(String(formData.get("delta") || "").replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x660)));
  if (!z.string().uuid().safeParse(variantId).success) return actionFail("الصنف غير صحيح");
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100000) return actionFail("اكتب كمية صحيحة (عدد صحيح غير صفر)");
  const reason = String(formData.get("reason") || "").slice(0, 200);
  const { data, error } = await supabase.rpc("adjust_stock", { p_variant_id: variantId, p_delta: delta, p_reason: reason });
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/inventory");
  revalidatePath("/products");
  revalidatePath("/pos");
  revalidatePath("/shop");
  const after = Number((data as { after?: number } | null)?.after ?? 0);
  return { ...actionOk(), message: `تم. الرصيد بقى ${after.toLocaleString("ar-EG")}.` };
}


const storeVideoSchema = z.object({
  title: z.string().trim().min(1).max(120),
  public_id: z.string().trim().min(3).max(300),
  video_url: z.string().url(),
  poster_url: z.union([z.string().url(), z.literal("")]).optional(),
  product_id: z.union([z.string().uuid(), z.literal("")]).optional(),
});

/** Save a video the admin has already uploaded to Cloudinary. */
export async function addStoreVideo(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = storeVideoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionFail("راجع اسم الفيديو والملف قبل الحفظ");

  const title = cleanVideoTitle(parsed.data.title);
  if (!title.ok) return actionFail(title.error);

  const { data: last } = await supabase
    .from("store_videos")
    .select("position")
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error } = await supabase.from("store_videos").insert({
    title: title.title,
    public_id: parsed.data.public_id,
    video_url: parsed.data.video_url,
    poster_url: parsed.data.poster_url || null,
    product_id: parsed.data.product_id || null,
    position: Number(last?.position ?? 0) + 1,
    is_visible: true,
  });

  if (error) return actionFail(dbMessage(error));
  revalidatePath("/settings");
  revalidatePath("/");
  revalidatePath("/shop");
  return { ...actionOk(), message: "تم حفظ الفيديو." };
}

/** Rename, reorder, or show/hide a video. */
export async function updateStoreVideo(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") || "");
  if (!z.string().uuid().safeParse(id).success) return actionFail("الفيديو غير معروف");

  const title = cleanVideoTitle(String(formData.get("title") || ""));
  if (!title.ok) return actionFail(title.error);

  const position = Number(formData.get("position") || 0);
  const patch = {
    title: title.title,
    position: Number.isFinite(position) ? Math.trunc(position) : 0,
    is_visible: formData.get("is_visible") === "on",
  };

  const { error } = await supabase.from("store_videos").update(patch).eq("id", id);
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/settings");
  revalidatePath("/");
  revalidatePath("/shop");
  return { ...actionOk(), message: "تم تحديث الفيديو." };
}

/** Remove a video row. The Cloudinary file is left alone so a mistaken delete is recoverable. */
export async function deleteStoreVideo(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") || "");
  if (!z.string().uuid().safeParse(id).success) return actionFail("الفيديو غير معروف");

  const { error } = await supabase.from("store_videos").delete().eq("id", id);
  if (error) return actionFail(dbMessage(error));
  revalidatePath("/settings");
  revalidatePath("/");
  revalidatePath("/shop");
  return { ...actionOk(), message: "تم حذف الفيديو من المتجر." };
}
