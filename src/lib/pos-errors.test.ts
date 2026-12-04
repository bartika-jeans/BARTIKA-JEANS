import { describe, expect, it } from "vitest";
import { describeSaleError } from "./pos-errors";

const GENERIC_START = "تعذر إتمام البيع";

describe("describeSaleError", () => {
  it("explains a missing cash session in Arabic and says the cart is safe", () => {
    const text = describeSaleError("يجب فتح وردية نقدية قبل إصدار فاتورة البيع");
    expect(text).toContain("افتح وردية");
    expect(text).toContain("سلتك محفوظة");
  });

  it("never shows the Next.js production placeholder", () => {
    const text = describeSaleError(
      "An error occurred in the Server Components render. The specific message is omitted in production builds to avoid leaking sensitive details. A digest property is included on this error instance which may provide additional details about the nature of the error.",
    );
    expect(text.startsWith(GENERIC_START)).toBe(true);
  });

  it("maps stock failures", () => {
    expect(describeSaleError("الكمية غير كافية للمخزون")).toContain("المخزون");
    expect(describeSaleError("تغير المخزون أثناء إتمام البيع؛ أعد المحاولة")).toContain("المخزون");
  });

  it("maps auth failures", () => {
    expect(describeSaleError("يجب تسجيل الدخول")).toContain("سجّل الدخول");
    expect(describeSaleError("الحساب غير مفعل")).toContain("سجّل الدخول");
  });

  it("passes a readable payment message through", () => {
    expect(describeSaleError("قيمة الدفع غير صحيحة")).toContain("سلتك محفوظة");
  });

  it("falls back for empty or unknown text", () => {
    expect(describeSaleError("")).toContain(GENERIC_START);
    expect(describeSaleError("x")).toContain(GENERIC_START);
  });
});
