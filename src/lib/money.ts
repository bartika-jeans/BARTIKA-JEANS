/**
 * One money format for the whole shop.
 *
 * The screen, the printed 80mm receipt and the customer's statement must read the
 * same amount the same way, in Arabic-Indic digits, because that is what the shop
 * owner and his customers read on paper. Excel keeps real numbers (see daily-export)
 * so the accountant's formulas still work.
 */
const AR = "٠١٢٣٤٥٦٧٨٩";

function arDigits(s: string): string {
  return s.replace(/[0-9]/g, (d) => AR[Number(d)]);
}

/** Amount with two decimals, no currency: for cells under a "ج.م" column header. */
export function moneyNum(value: number | string | null | undefined): string {
  const n = Number(value);
  const v = Number.isFinite(n) ? n : 0;
  const s = Math.abs(v).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  // Arabic decimal and thousands separators, as the shop already reads them on screen.
  return (v < 0 ? "-" : "") + arDigits(s).replace(/\./g, "\u066B").replace(/,/g, "\u066C");
}

/** Amount with two decimals and the currency. */
export function money(value: number | string | null | undefined): string {
  return `${moneyNum(value)} ج.م`;
}
