/**
 * Server actions in production replace thrown error messages with a generic digest text,
 * so the POS never shows the database message directly. Map the known sale failures to
 * clear Arabic instructions instead, and keep an unknown failure readable.
 */
const GENERIC = "تعذر إتمام البيع. لم يتم حفظ أي شيء ولم تُخصم أي كمية؛ سلتك كما هي. راجع الاتصال وحاول مرة أخرى.";

export function describeSaleError(message: string | null | undefined): string {
  const text = (message || "").trim();
  if (!text) return GENERIC;
  // Next.js production placeholder for a redacted server action error.
  if (/Server Components render|omitted in production builds|digest property/i.test(text)) return GENERIC;

  if (/وردية نقدية/.test(text)) {
    return "لا توجد وردية نقدية مفتوحة، ولذلك لم تُصدر الفاتورة. افتح وردية من صفحة الخزينة (الخزينة ← فتح وردية) ثم اضغط اعتماد البيع مرة أخرى. سلتك محفوظة كما هي.";
  }
  if (/الكمية غير كافية|تغير المخزون/.test(text)) {
    return "الكمية المتاحة في المخزون لا تكفي هذا الصنف الآن. راجع الكمية أو أزل الصنف ثم أعد المحاولة. سلتك محفوظة كما هي.";
  }
  if (/غير موجود في سجل المخزون|الصنف غير موجود أو غير نشط/.test(text)) {
    return "هذا الصنف غير متاح للبيع الآن (غير نشط أو غير مسجل في المخزون). أزله من السلة ثم أعد المحاولة.";
  }
  if (/تسجيل الدخول|غير مفعل/.test(text)) {
    return "انتهت الجلسة أو الحساب غير مفعل. سجّل الدخول من جديد ثم أعد المحاولة؛ سلتك محفوظة كما هي.";
  }
  if (/الخصم/.test(text)) {
    return "نسبة الخصم أكبر من الحد المسموح لحسابك. عدّل الخصم ثم أعد المحاولة.";
  }
  if (/قيمة الدفع|وسيلة الدفع|رقم العميل|المبلغ/.test(text)) {
    return text + " سلتك محفوظة كما هي.";
  }
  return text.length > 2 ? text : GENERIC;
}
