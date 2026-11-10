/**
 * Charges on an Invoice (rent, security deposit, in-house Utility Charges) and
 * how a Payment is split across them.
 *
 * Default Payment split order is security deposit → rent → water → electricity
 * → waste. A Payment cannot exceed what its Invoice still owes — except a
 * gateway payment already taken, whose excess is attributed to rent. Legacy
 * payments with no stored split were recorded rent-first, so history is
 * replayed rent-first.
 */

// Relative, not "@/": scripts/gateway-overpayment-survey.ts loads this file under plain ts-node (no path aliases).
import { applyInOrder, isOverpaymentRefused, overApplied } from "../../utils/payment-application";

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

const LEGACY_ORDER: readonly ChargeType[] = [
  "RENT",
  "SECURITY_DEPOSIT",
  "WATER",
  "ELECTRICITY",
  "WASTE",
];

const TOLERANCE = 0.02;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function num(n: number | null | undefined): number {
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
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

export type InvoiceChargeFields = {
  includesSecurityDeposit: boolean;
  rentAmount: number | null;
  securityDepositAmount: number | null;
  waterAmount?: number | null;
  electricityAmount?: number | null;
  wasteAmount?: number | null;
  totalAmount: number;
};

/** Amount of each charge an Invoice carries. */
export function invoiceChargeAmounts(invoice: InvoiceChargeFields): ChargeAmounts {
  const c = emptyCharges();
  c.WATER = round2(Math.max(0, num(invoice.waterAmount)));
  c.ELECTRICITY = round2(Math.max(0, num(invoice.electricityAmount)));
  c.WASTE = round2(Math.max(0, num(invoice.wasteAmount)));
  c.SECURITY_DEPOSIT = invoice.includesSecurityDeposit
    ? round2(Math.max(0, num(invoice.securityDepositAmount)))
    : 0;
  const utilities = c.WATER + c.ELECTRICITY + c.WASTE;
  // Legacy rows may have no rentAmount: rent is whatever the other charges don't explain.
  c.RENT =
    invoice.rentAmount != null && (invoice.rentAmount > 0 || utilities > 0 || c.SECURITY_DEPOSIT > 0)
      ? round2(Math.max(0, invoice.rentAmount))
      : round2(Math.max(0, num(invoice.totalAmount) - c.SECURITY_DEPOSIT - utilities));
  return c;
}

export type PaymentChargeFields = {
  amount: number;
  allocatedRent?: number | null;
  allocatedDeposit?: number | null;
  allocatedWater?: number | null;
  allocatedElectricity?: number | null;
  allocatedWaste?: number | null;
};

/** Stored split of a Payment, or null for legacy payments that never stored one. */
export function storedPaymentCharges(p: PaymentChargeFields): ChargeAmounts | null {
  const stored = [
    p.allocatedRent,
    p.allocatedDeposit,
    p.allocatedWater,
    p.allocatedElectricity,
    p.allocatedWaste,
  ];
  if (stored.every((v) => v == null)) return null;

  const c = emptyCharges();
  c.WATER = round2(Math.max(0, num(p.allocatedWater)));
  c.ELECTRICITY = round2(Math.max(0, num(p.allocatedElectricity)));
  c.WASTE = round2(Math.max(0, num(p.allocatedWaste)));
  const utilities = c.WATER + c.ELECTRICITY + c.WASTE;
  const amount = num(p.amount);

  if (p.allocatedRent != null && p.allocatedDeposit != null) {
    c.RENT = round2(Math.max(0, p.allocatedRent));
    c.SECURITY_DEPOSIT = round2(Math.max(0, p.allocatedDeposit));
  } else if (p.allocatedRent != null) {
    c.RENT = round2(Math.max(0, p.allocatedRent));
    c.SECURITY_DEPOSIT = round2(Math.max(0, amount - c.RENT - utilities));
  } else if (p.allocatedDeposit != null) {
    c.SECURITY_DEPOSIT = round2(Math.max(0, p.allocatedDeposit));
    c.RENT = round2(Math.max(0, amount - c.SECURITY_DEPOSIT - utilities));
  } else {
    c.RENT = round2(Math.max(0, amount - utilities));
  }
  return c;
}

export function chargesToPaymentFields(c: ChargeAmounts) {
  return {
    allocatedRent: c.RENT,
    allocatedDeposit: c.SECURITY_DEPOSIT,
    allocatedWater: c.WATER,
    allocatedElectricity: c.ELECTRICITY,
    allocatedWaste: c.WASTE,
  };
}

export function remainingCharges(
  charges: ChargeAmounts,
  priorPaid: ChargeAmounts = emptyCharges(),
): ChargeAmounts {
  const out = emptyCharges();
  for (const t of CHARGE_TYPES) out[t] = round2(Math.max(0, charges[t] - priorPaid[t]));
  return out;
}

/** Fill charges in `order` from `amount`; overpayment goes to rent. */
function fillInOrder(
  amount: number,
  remaining: ChargeAmounts,
  order: readonly ChargeType[],
): ChargeAmounts {
  const out = emptyCharges();
  // The order of application is the lifted, module-neutral rule (brief 8 D).
  const { parts, left } = applyInOrder(
    round2(Math.max(0, num(amount))),
    order.map((t) => ({ key: t, owed: remaining[t] })),
    round2,
  );
  for (const p of parts) out[p.key] = p.amount;
  if (left > 0) out.RENT = round2(out.RENT + left);
  return out;
}

/**
 * Split of a new Payment of `amount` against an Invoice's `charges`, given what
 * earlier payments covered. `requested` is a staff-chosen split; otherwise the
 * default order applies. `charges` null means the payment has no Invoice (all rent).
 * Throws with a user-facing message when a requested split is invalid.
 */
export function resolveAllocation(input: {
  amount: number;
  charges: ChargeAmounts | null;
  priorPaid?: ChargeAmounts;
  requested?: Partial<ChargeAmounts>;
  /** Gateway payments already taken: excess goes to rent instead of being rejected. */
  allowOverpayment?: boolean;
}): ChargeAmounts {
  const amount = round2(num(input.amount));
  if (!input.charges) {
    const nonRent = CHARGE_TYPES.filter((t) => t !== "RENT" && num(input.requested?.[t]) > 1e-9);
    if (nonRent.length) {
      throw new Error(`Payment has no invoice to allocate ${CHARGE_LABELS[nonRent[0]].toLowerCase()} against`);
    }
    return { ...emptyCharges(), RENT: amount };
  }

  const remaining = remainingCharges(input.charges, input.priorPaid);
  const owed = totalOfCharges(remaining);
  // M1 (lifted): only money already taken may exceed what is owed.
  if (isOverpaymentRefused({ amount, owed, tolerance: TOLERANCE, moneyAlreadyTaken: !!input.allowOverpayment })) {
    throw new Error(`Payment exceeds what the invoice still owes (${owed.toFixed(2)})`);
  }
  const requested = input.requested;
  const hasRequest =
    requested && CHARGE_TYPES.some((t) => requested[t] != null);
  if (!hasRequest) return fillInOrder(amount, remaining, CHARGE_TYPES);

  const out = emptyCharges();
  for (const t of CHARGE_TYPES) {
    const v = round2(num(requested![t]));
    if (v < -1e-9) throw new Error("Allocation amounts cannot be negative");
    out[t] = Math.max(0, v);
  }
  if (Math.abs(totalOfCharges(out) - amount) > TOLERANCE) {
    throw new Error(
      `Allocation must equal payment amount (${amount.toFixed(2)})`,
    );
  }
  for (const t of CHARGE_TYPES) {
    // Rent absorbs a gateway overpayment only.
    if (t === "RENT" && input.allowOverpayment) continue;
    if (out[t] > remaining[t] + TOLERANCE) {
      throw new Error(
        `${CHARGE_LABELS[t]} allocation exceeds remaining ${CHARGE_LABELS[t].toLowerCase()} due (${remaining[t].toFixed(2)})`,
      );
    }
  }
  return out;
}

/**
 * Charges an Invoice's payments paid more than it billed (e.g. "deposit" chosen
 * on two payments): each with what was billed and what the splits paid. A
 * gateway payment's excess on rent (`allowRentOver`) is not counted.
 */
export function overpaidCharges<T extends PaymentChargeFields & { id: string }>(
  charges: ChargeAmounts,
  payments: T[],
  options: { allowRentOver?: boolean } = {},
): { type: ChargeType; billed: number; paid: number }[] {
  let paid = emptyCharges();
  for (const split of allocatePaymentsChronologically(charges, payments).values()) paid = sumCharges(paid, split);
  // C5 / M1 (lifted): rent is exempt only for the gateway payment being recorded.
  return overApplied(
    CHARGE_TYPES.map((t) => ({ key: t, billed: charges[t], paid: paid[t] })),
    { tolerance: TOLERANCE, exemptKey: options.allowRentOver ? ("RENT" as const) : undefined },
  ).map((o) => ({ type: o.key, billed: round2(o.billed), paid: round2(o.paid) }));
}

export type SplitProblemGroup = "RENT_OVER_WITHIN_TOTAL" | "OVER_TOTAL";

/**
 * Which kind of split problem an Invoice has (round 5 R5-A2-1, the addition; brief 8 A). The
 * split-problem report and the pre-release gateway survey both use it, so they cannot disagree.
 *
 *  OVER_TOTAL              total paid > total billed (+ TOLERANCE): the payer paid more than the
 *                          Invoice. No re-split can clear it (some charge stays over whatever the
 *                          split), and no partial refund may clear it until known-bugs row 11 is
 *                          fixed (R5-A2-1a). Expected: acknowledged, not acted on.
 *  RENT_OVER_WITHIN_TOTAL  otherwise: a charge paid more than it billed inside the total, so another
 *                          charge is short by the same amount. Fixable now by a re-split. In the
 *                          report this group holds any such charge: rent taken twice is the case C5
 *                          named; a deposit chosen twice is the same defect with the same fix.
 *
 * `overWithinTotal` is the part of the charges' overpayment that the total's excess does not
 * explain (the sum over the over charges of paid - billed, minus the excess): what is mis-split.
 * On an OVER_TOTAL Invoice, a value above 0 means a charge was also taken twice inside the total.
 */
export function classifySplitProblem(
  charges: ChargeAmounts,
  payments: { amount: number }[],
  over: { billed: number; paid: number }[],
): { group: SplitProblemGroup; billedTotal: number; paidTotal: number; excess: number; overWithinTotal: number } {
  const billedTotal = totalOfCharges(charges);
  const paidTotal = round2(payments.reduce((s, p) => s + p.amount, 0));
  const overTotal = paidTotal > billedTotal + TOLERANCE;
  const excess = overTotal ? round2(paidTotal - billedTotal) : 0;
  const mis = round2(over.reduce((s, o) => s + (o.paid - o.billed), 0) - excess);
  return { group: overTotal ? "OVER_TOTAL" : "RENT_OVER_WITHIN_TOTAL", billedTotal, paidTotal, excess, overWithinTotal: mis > TOLERANCE ? mis : 0 };
}

/**
 * Split of each payment on one Invoice, oldest first: stored splits as recorded,
 * legacy rows rent-first against what is still owed.
 */
export function allocatePaymentsChronologically<T extends PaymentChargeFields & { id: string }>(
  charges: ChargeAmounts,
  payments: T[],
): Map<string, ChargeAmounts> {
  const out = new Map<string, ChargeAmounts>();
  let prior = emptyCharges();
  for (const p of payments) {
    const split =
      storedPaymentCharges(p) ??
      fillInOrder(p.amount, remainingCharges(charges, prior), LEGACY_ORDER);
    out.set(p.id, split);
    prior = sumCharges(prior, split);
  }
  return out;
}
