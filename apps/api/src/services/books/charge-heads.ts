/**
 * The charge heads a rent Invoice can carry (rent, security deposit, the
 * in-house utilities) and the two pure sums over them. Owned by the books
 * (P2-1 slice 5): the rent posting plans and the opening rules decide which
 * Ledger Account each head goes to, so the vocabulary is the books' input
 * contract, as `StockValuationForBooks` is for stock. How an Invoice's fields
 * become these amounts, and how a Payment is split across them, is pm's
 * (`services/financial/charges.ts`, which re-exports this file).
 */

/** Default order in which a Payment settles an Invoice's charges. */
export const CHARGE_TYPES = [
  "SECURITY_DEPOSIT",
  "RENT",
  "WATER",
  "ELECTRICITY",
  "WASTE",
] as const;

export type ChargeType = (typeof CHARGE_TYPES)[number];
export type ChargeAmounts = Record<ChargeType, number>;

export const UTILITY_CHARGE_TYPES = ["WATER", "ELECTRICITY", "WASTE"] as const;
export type UtilityChargeType = (typeof UTILITY_CHARGE_TYPES)[number];

export const CHARGE_LABELS: Record<ChargeType, string> = {
  SECURITY_DEPOSIT: "Security deposit",
  RENT: "Rent",
  WATER: "Water",
  ELECTRICITY: "Electricity",
  WASTE: "Waste",
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function emptyCharges(): ChargeAmounts {
  return { SECURITY_DEPOSIT: 0, RENT: 0, WATER: 0, ELECTRICITY: 0, WASTE: 0 };
}

export function sumCharges(a: ChargeAmounts, b: ChargeAmounts): ChargeAmounts {
  const out = emptyCharges();
  for (const t of CHARGE_TYPES) out[t] = round2(a[t] + b[t]);
  return out;
}

export function totalOfCharges(c: ChargeAmounts): number {
  return round2(CHARGE_TYPES.reduce((s, t) => s + c[t], 0));
}
