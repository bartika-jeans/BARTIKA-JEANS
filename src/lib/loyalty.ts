/**
 * Loyalty points are money the moment they are spent, so the arithmetic lives in one place:
 * the cashier screen, the invoice and the database all have to agree on what a point is worth.
 *
 * The database is still the authority (it derives the points from the money it is handed and
 * refuses anything that does not divide evenly), this is the same rule on the client so the
 * cashier sees the right number before the sale is sent.
 */

/** What a whole number of points is worth in money, rounded to piastres. */
export function pointsToMoney(points: number, pointValue: number): number {
  if (!Number.isFinite(points) || !Number.isFinite(pointValue) || points <= 0 || pointValue <= 0) return 0;
  return Math.round(Math.floor(points) * pointValue * 100) / 100;
}

/** How many whole points a money amount buys at this point value. */
export function moneyToPoints(money: number, pointValue: number): number {
  if (!Number.isFinite(money) || !Number.isFinite(pointValue) || money <= 0 || pointValue <= 0) return 0;
  return Math.floor(money / pointValue);
}

/**
 * The most points worth using on this invoice: never more than the customer holds, never more
 * than the amount still due after the money already entered.
 */
export function maxRedeemablePoints(balance: number, pointValue: number, due: number): number {
  if (pointValue <= 0) return 0;
  const byDue = moneyToPoints(due, pointValue);
  return Math.max(0, Math.min(Math.floor(balance), byDue));
}

/** Points earned on money actually paid at this rate (points per 100), matching create_sale. */
export function pointsEarned(moneyPaid: number, pointsPer100: number): number {
  if (!Number.isFinite(moneyPaid) || !Number.isFinite(pointsPer100)) return 0;
  if (moneyPaid <= 0 || pointsPer100 <= 0) return 0;
  return Math.floor((moneyPaid * pointsPer100) / 100);
}
