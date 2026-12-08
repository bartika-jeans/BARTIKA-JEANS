import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  join(process.cwd(), "supabase/migrations/20261209070600_0106_sale_coupon.sql"),
  "utf8",
);

describe("a sale with a coupon", () => {
  it("takes the code from the caller and the amount from the database", () => {
    expect(migration).toContain("p_coupon_code text DEFAULT NULL::text");
    expect(migration).toContain("v_coupon := public.validate_coupon(p_coupon_code, v_subtotal - v_discount);");
    expect(migration).toContain("v_total := v_subtotal - v_discount - v_coupon_discount;");
  });

  it("refuses the whole sale when the code is refused", () => {
    expect(migration).toContain("if not coalesce((v_coupon->>'ok')::boolean, false) then");
    expect(migration).toContain("raise exception '%', coalesce(v_coupon->>'error', 'الكود غير صالح.');");
  });

  it("spends one use only when it really writes a sale", () => {
    expect(migration).toContain("if v_created and v_coupon_code is not null then");
    expect(migration).toContain("update public.coupons set used_count = used_count + 1 where code = v_coupon_code;");
  });

  it("records the code and the amount on the sale and on its lines", () => {
    expect(migration).toContain("add column if not exists coupon_code text");
    expect(migration).toContain("add column if not exists coupon_discount numeric(12, 2) not null default 0");
    expect(migration).toContain("round((v_discount + v_coupon_discount) * (v_line / v_subtotal), 2)");
  });
});
