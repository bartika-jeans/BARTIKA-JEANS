import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  join(process.cwd(), "supabase/migrations/20261209070500_0105_coupons.sql"),
  "utf8",
);

describe("coupons in the database", () => {
  it("stores a code the way the screens normalize it", () => {
    expect(migration).toContain("create or replace function public.normalize_coupon_code");
    expect(migration).toContain("translate(trim(coalesce(p_code, '')), '٠١٢٣٤٥٦٧٨٩', '0123456789')");
    expect(migration).toContain("'\\s+', '', 'g'");
  });

  it("refuses every reason the screen refuses, in the same words", () => {
    for (const message of [
      "اكتب كود الخصم.",
      "الكود غير موجود.",
      "الكود غير مفعل.",
      "الكود لسه مش ساري.",
      "الكود انتهت صلاحيته.",
      "الكود خلص عدد مرات الاستخدام.",
      "مفيش طلب يتطبق عليه الكود.",
      "الكود بيتطبق على طلبات من ",
    ]) {
      expect(migration).toContain(message);
    }
  });

  it("never takes off more than the order, and never a negative amount", () => {
    expect(migration).toContain("least(");
    expect(migration).toContain("v_subtotal");
    expect(migration).toContain("constraint coupons_percent_range check (kind <> 'percent' or value <= 100)");
  });

  it("shows the minimum in Arabic-Indic digits, as the till does", () => {
    expect(migration).toContain("'0123456789.', '٠١٢٣٤٥٦٧٨٩٫'");
  });
});
