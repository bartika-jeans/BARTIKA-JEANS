/**
 * Pins the layaway arithmetic and the words the shop sees. The database refuses the same three
 * things; these tests make sure the screen says it first, in Arabic, instead of showing a
 * Postgres error to a customer standing at the counter.
 */
import { describe, expect, it } from "vitest";
import { canComplete, daysBetween, depositError, layawayState, paidTotal, paymentError, progressPercent, remainingAmount, type Layaway } from "./layaway";

const open: Layaway = { total: 1000, paid: 400, deposit: 100, dueDate: "2026-12-31", status: "open" };

describe("layaway", () => {
  it("knows what is still owed, and never goes below zero", () => {
    expect(remainingAmount(1000, 400)).toBe(600);
    expect(remainingAmount("1000", "1000")).toBe(0);
    expect(remainingAmount(500, 800)).toBe(0);
    expect(remainingAmount(0.1 + 0.2, 0)).toBeCloseTo(0.3, 2);
  });

  it("counts the days to the due date, backwards when it has passed", () => {
    expect(daysBetween("2026-12-09", "2026-12-31")).toBe(22);
    expect(daysBetween("2026-12-09", "2026-12-09")).toBe(0);
    expect(daysBetween("2026-12-31", "2026-12-09")).toBe(-22);
    expect(daysBetween("not a day", "2026-12-09")).toBe(0);
  });

  it("reads a layaway as paid, due or overdue", () => {
    expect(layawayState(open, "2026-12-09")).toEqual({ kind: "due", daysLeft: 22 });
    expect(layawayState(open, "2027-01-05")).toEqual({ kind: "overdue", daysLeft: -5 });
    expect(layawayState({ ...open, paid: 1000 }, "2027-01-05").kind).toBe("paid");
  });

  it("refuses a deposit that is negative, zero total, or above the total", () => {
    expect(depositError(1000, 200)).toBeNull();
    expect(depositError(1000, 1000)).toBeNull();
    expect(depositError(0, 0)).toContain("أكبر من صفر");
    expect(depositError(1000, -1)).toContain("بالسالب");
    expect(depositError(1000, 1200)).toContain("أكبر من إجمالي الطلب");
  });

  it("refuses a payment on a closed order, a zero payment, and an overpayment", () => {
    expect(paymentError(open, 600)).toBeNull();
    expect(paymentError(open, 601)).toContain("أكبر من الباقي");
    expect(paymentError(open, 0)).toContain("أكبر من صفر");
    expect(paymentError({ ...open, status: "completed" }, 10)).toContain("مقفول");
    expect(paymentError({ ...open, status: "cancelled" }, 10)).toContain("مقفول");
    expect(paymentError({ ...open, paid: 1000 }, 10)).toContain("مسدد بالكامل");
  });

  it("adds up the payments from the rows, not from a running total", () => {
    expect(paidTotal([{ amount: 100 }, { amount: "250.5" }, { amount: 0.5 }])).toBe(351);
    expect(paidTotal([])).toBe(0);
  });

  it("shows progress between 0 and 100, and caps a stale overpayment", () => {
    expect(progressPercent({ ...open, paid: 0 })).toBe(0);
    expect(progressPercent({ ...open, paid: 250 })).toBe(25);
    expect(progressPercent({ ...open, paid: 5000 })).toBe(100);
    expect(progressPercent({ ...open, total: 0 })).toBe(0);
  });

  it("allows the handover only when nothing is owed and the order is open", () => {
    expect(canComplete({ ...open, paid: 1000 })).toBe(true);
    expect(canComplete({ ...open, paid: 999.99 })).toBe(false);
    expect(canComplete({ ...open, paid: 1000, status: "completed" })).toBe(false);
    expect(canComplete({ ...open, paid: 1000, status: "cancelled" })).toBe(false);
  });
});
