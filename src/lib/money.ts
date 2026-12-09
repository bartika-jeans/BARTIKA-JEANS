/**
 * One money format for the whole shop.
 *
 * Every screen, the printed 80mm receipt, the invoice and the customer's statement read the
 * amount the same way: Latin digits and the EGP currency label, because that is what the shop
 * owner asked for and what his customers see on the price tags. Excel keeps real numbers (see
 * daily-export) so the accountant's formulas still work.
 */

/** Amount with two decimals, no currency: for cells under an "EGP" column header. */
export function moneyNum(value: number | string | null | undefined): string {
  const n = Number(value);
  const v = Number.isFinite(n) ? n : 0;
  const s = Math.abs(v).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return (v < 0 ? "-" : "") + s;
}

/** Amount with two decimals and the currency. */
export function money(value: number | string | null | undefined): string {
  // The isolate marks keep "550.00 EGP" in that order inside right-to-left Arabic text,
  // where the two Latin runs would otherwise swap places.
  return `\u2066${moneyNum(value)} EGP\u2069`;
}
