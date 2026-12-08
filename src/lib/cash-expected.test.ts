import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("expected cash on the till", () => {
  it("computes the figure in one place and has the close use it", () => {
    const migration = read("supabase/migrations/20261209070400_0104_cash_expected.sql");
    expect(migration).toContain("create or replace function public.cash_session_expected");
    // The close must not re-derive the sums: it reads them from the same function.
    const closeBody = migration.slice(migration.indexOf("create or replace function public.close_cash_session"));
    expect(closeBody).toContain("public.cash_session_expected(p_session_id)");
    expect(closeBody).not.toContain("from public.payments payment");
    expect(closeBody).not.toContain("from public.layaway_payments payment");
  });

  it("shows the live figure for an open shift instead of the stored one", () => {
    const page = read("src/app/cash/page.tsx");
    expect(page).toContain('supabase.rpc("cash_session_expected"');
    expect(page).toContain('filter((session) => session.status === "open")');
    // The stored column is only written at close, so the open branch must not read it.
    const openBranch = page.slice(page.indexOf("const expectedFor"), page.indexOf("const expectedFor") + 300);
    expect(openBranch).toContain("liveExpected.get(session.id)");
  });

  it("asks for confirmation naming the seller and the shift before closing", () => {
    const page = read("src/app/cash/page.tsx");
    expect(page).toContain("confirm={`إغلاق وردية ${sellerName(session.seller_id)}");
    const form = read("src/components/action-form.tsx");
    expect(form).toContain("if (confirm && !window.confirm(confirm)) event.preventDefault();");
  });
});
