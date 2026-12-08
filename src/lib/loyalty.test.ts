import { describe, expect, it } from "vitest";
import { maxRedeemablePoints, moneyToPoints, pointsEarned, pointsToMoney } from "./loyalty";

describe("loyalty points arithmetic", () => {
  it("prices whole points and ignores fractions of a point", () => {
    expect(pointsToMoney(30, 1)).toBe(30);
    expect(pointsToMoney(30, 0.5)).toBe(15);
    expect(pointsToMoney(30.9, 1)).toBe(30);
    expect(pointsToMoney(0.4, 1)).toBe(0);
  });

  it("is worth nothing while the shop has set no point value", () => {
    expect(pointsToMoney(500, 0)).toBe(0);
    expect(moneyToPoints(500, 0)).toBe(0);
    expect(maxRedeemablePoints(500, 0, 600)).toBe(0);
  });

  it("never redeems more than the balance or more than the amount due", () => {
    expect(maxRedeemablePoints(28, 1, 600)).toBe(28);
    expect(maxRedeemablePoints(500, 1, 40)).toBe(40);
    expect(maxRedeemablePoints(0, 1, 600)).toBe(0);
    expect(maxRedeemablePoints(28, 2, 600)).toBe(28);
  });

  it("earns points on money paid at the shop rate, floor like the database", () => {
    expect(pointsEarned(600, 5)).toBe(30);
    expect(pointsEarned(570, 5)).toBe(28);
    expect(pointsEarned(19, 5)).toBe(0);
    expect(pointsEarned(600, 0)).toBe(0);
  });
});
