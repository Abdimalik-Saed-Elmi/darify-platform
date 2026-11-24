/**
 * Margin between an in-house Utility Provider's selling and buying rate.
 * Kept in step with server/src/services/utility/bulk-utility-bill-rules.ts.
 */
export type UtilityMargin = {
  /** Selling − buying, per unit (metered) or per period (waste). */
  margin: number;
  /** Margin as a % of the buying rate (0.10 on 0.30 → 33.33). Null when buying is 0. */
  marginPct: number | null;
  sellingBelowBuying: boolean;
};

const finite = (n: unknown): number | null => {
  if (n === null || n === undefined || n === "") return null;
  const v = typeof n === "number" ? n : Number(n);
  return Number.isFinite(v) ? v : null;
};

export function utilityMargin(sellingRate: unknown, buyingRate: unknown): UtilityMargin | null {
  const selling = finite(sellingRate);
  const buying = finite(buyingRate);
  if (selling === null || buying === null) return null;
  const margin = Math.round((selling - buying) * 1e6) / 1e6;
  return {
    margin,
    marginPct: buying > 0 ? Math.round((margin / buying) * 10000) / 100 : null,
    sellingBelowBuying: selling < buying,
  };
}

/** Rates can be fractions of a cent per kWh: keep up to 4 decimals. */
export function formatRate(n: number): string {
  const rounded = Math.round(n * 1e4) / 1e4;
  return rounded.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}
