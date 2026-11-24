/**
 * The money vocabulary of ADR-010 and ADR-056, as types.
 *
 * Money is integer minor units. Percentages are integer basis points (10000 = 100%). A rate -
 * money per unit of measure - is an integer in a named sub-minor scale, because Decimal(18,2) on a
 * utility rate rounds 0.0085 per kWh to 0.01, an 18% error on every metered bill.
 *
 * Nothing here converts between the three scales silently. The three brands exist so that a
 * basis-point value cannot be assigned to a money field by accident: that is the single mistake
 * P4.5 is most likely to make across 344 arithmetic sites.
 *
 * MONEY STAYS FLOATING UNTIL P4.5. These types describe the destination, not the current schema.
 */

/** A nominal brand. A plain property rather than a `unique symbol`, because a non-exported
 *  `declare const ... : unique symbol` cannot appear in emitted declarations. */
export type Brand<T, B extends string> = T & { readonly __sukaanBrand: B };

/** An amount of money, in the currency's minor unit (cents). Always an integer. */
export type AmountMinor = Brand<number, "AmountMinor">;

/** A percentage in basis points: 10000 = 100%, 1 = 0.01%. Always an integer. */
export type BasisPoints = Brand<number, "BasisPoints">;

/** Money per unit of measure, in micros of the minor unit: 1_000_000 = one minor unit per unit. */
export type RatePerUnitMicros = Brand<number, "RatePerUnitMicros">;

export const BASIS_POINTS_SCALE = 10_000;
export const RATE_MICROS_SCALE = 1_000_000;

function requireInteger(value: number, what: string): void {
  if (!Number.isInteger(value)) {
    throw new RangeError(
      `${what} must be an integer, found ${value}. Money is never a float (ADR-010).`,
    );
  }
}

export function amountMinor(value: number): AmountMinor {
  requireInteger(value, "AmountMinor");
  return value as AmountMinor;
}

export function basisPoints(value: number): BasisPoints {
  requireInteger(value, "BasisPoints");
  return value as BasisPoints;
}

export function ratePerUnitMicros(value: number): RatePerUnitMicros {
  requireInteger(value, "RatePerUnitMicros");
  return value as RatePerUnitMicros;
}

/** A polymorphic money-or-percentage field, as ADR-056 splits it: exactly one side is set.
 *  `UnitFeeSettings.serviceFeeValue`, `PromoCode.discountValue` and
 *  `FinancialPayment.discountValue` are the three fields this describes. */
export type FeeValue =
  | { readonly kind: "PERCENTAGE"; readonly basisPoints: BasisPoints }
  | { readonly kind: "FIXED"; readonly amountMinor: AmountMinor };

/** Half-up rounding, applied once and at the edge. Returns minor units. */
export function applyBasisPoints(amount: AmountMinor, rate: BasisPoints): AmountMinor {
  const product = amount * rate;
  const rounded = Math.sign(product) * Math.round(Math.abs(product) / BASIS_POINTS_SCALE);
  return rounded as AmountMinor;
}
