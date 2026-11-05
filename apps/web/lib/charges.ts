import { formatMoney } from "@/lib/money";
/**
 * Charges on an Invoice (rent, Security Deposit, in-house Utility Charges) and
 * how a Payment is split across them. Mirrors server/src/services/financial/charges.ts.
 *
 * Default Payment split order is security deposit → rent → water → electricity
 * → waste; any overpayment is attributed to rent. Legacy payments with no stored
 * split were recorded rent-first, so history is replayed rent-first.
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

/** Display order: rent first, then Security Deposit, then Utility Charges. */
export const CHARGE_DISPLAY_ORDER: readonly ChargeType[] = [
  "RENT",
  "SECURITY_DEPOSIT",
  "WATER",
  "ELECTRICITY",
  "WASTE",
];

export const CHARGE_LABELS: Record<ChargeType, string> = {
  SECURITY_DEPOSIT: "Security deposit",
  RENT: "Rent",
  WATER: "Water",
  ELECTRICITY: "Electricity",
  WASTE: "Waste",
};

/** Short labels for chips and narrow columns. */
export const CHARGE_SHORT_LABELS: Record<ChargeType, string> = {
  SECURITY_DEPOSIT: "Sec. deposit",
  RENT: "Rent",
  WATER: "Water",
  ELECTRICITY: "Electricity",
  WASTE: "Waste",
};

/** Tailwind tones per charge (text / soft background / ring). */
export const CHARGE_TONES: Record<
  ChargeType,
  { text: string; bg: string; ring: string; border: string }
> = {
  RENT: {
    text: "text-emerald-700",
    bg: "bg-emerald-50",
    ring: "ring-emerald-100",
    border: "border-emerald-100",
  },
  SECURITY_DEPOSIT: {
    text: "text-violet-700",
    bg: "bg-violet-50",
    ring: "ring-violet-100",
    border: "border-violet-100",
  },
  WATER: {
    text: "text-sky-700",
    bg: "bg-sky-50",
    ring: "ring-sky-100",
    border: "border-sky-100",
  },
  ELECTRICITY: {
    text: "text-amber-700",
    bg: "bg-amber-50",
    ring: "ring-amber-100",
    border: "border-amber-100",
  },
  WASTE: {
    text: "text-stone-700",
    bg: "bg-stone-100",
    ring: "ring-stone-200",
    border: "border-stone-200",
  },
};

/** Payment create/response field holding each charge's share. */
export const CHARGE_ALLOCATION_FIELDS = {
  RENT: "allocatedRent",
  SECURITY_DEPOSIT: "allocatedDeposit",
  WATER: "allocatedWater",
  ELECTRICITY: "allocatedElectricity",
  WASTE: "allocatedWaste",
} as const satisfies Record<ChargeType, string>;

export type PaymentAllocationFields = {
  allocatedRent: number;
  allocatedDeposit: number;
  allocatedWater: number;
  allocatedElectricity: number;
  allocatedWaste: number;
};

const LEGACY_ORDER: readonly ChargeType[] = [
  "RENT",
  "SECURITY_DEPOSIT",
  "WATER",
  "ELECTRICITY",
  "WASTE",
];

export const CHARGE_TOLERANCE = 0.02;

export function round2(n: number): number {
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

export function utilitiesTotal(c: ChargeAmounts): number {
  return round2(UTILITY_CHARGE_TYPES.reduce((s, t) => s + c[t], 0));
}

/** Charges with a non-zero amount, in display order. */
export function nonZeroChargeTypes(
  ...amounts: Array<ChargeAmounts | null | undefined>
): ChargeType[] {
  return CHARGE_DISPLAY_ORDER.filter((t) =>
    amounts.some((c) => c != null && Math.abs(c[t]) > 1e-9),
  );
}

/** Coerce an API `{SECURITY_DEPOSIT,RENT,...}` object into ChargeAmounts. */
export function toChargeAmounts(
  raw: Partial<Record<ChargeType, number | null>> | null | undefined,
): ChargeAmounts | null {
  if (!raw || typeof raw !== "object") return null;
  const out = emptyCharges();
  for (const t of CHARGE_TYPES) out[t] = round2(num(raw[t]));
  return out;
}

export type InvoiceChargeFields = {
  includesSecurityDeposit?: boolean | null;
  rentAmount?: number | null;
  securityDepositAmount?: number | null;
  waterAmount?: number | null;
  electricityAmount?: number | null;
  wasteAmount?: number | null;
  totalAmount: number;
  /** Server-computed charge amounts (invoice list/detail). */
  charges?: Partial<Record<ChargeType, number | null>> | null;
};

/** Amount of each charge an Invoice carries (prefers server `charges`). */
export function invoiceChargeAmounts(invoice: InvoiceChargeFields): ChargeAmounts {
  const fromServer = toChargeAmounts(invoice.charges);
  if (fromServer) return fromServer;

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
    invoice.rentAmount != null &&
    (invoice.rentAmount > 0 || utilities > 0 || c.SECURITY_DEPOSIT > 0)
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

export function chargesToPaymentFields(c: ChargeAmounts): PaymentAllocationFields {
  return {
    allocatedRent: round2(c.RENT),
    allocatedDeposit: round2(c.SECURITY_DEPOSIT),
    allocatedWater: round2(c.WATER),
    allocatedElectricity: round2(c.ELECTRICITY),
    allocatedWaste: round2(c.WASTE),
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
  let left = round2(Math.max(0, num(amount)));
  for (const t of order) {
    const take = round2(Math.min(left, remaining[t]));
    out[t] = take;
    left = round2(left - take);
  }
  if (left > 0) out.RENT = round2(out.RENT + left);
  return out;
}

/** Default split of a new Payment: deposit → rent → utilities, overpayment to rent. */
export function defaultChargeSplit(amount: number, remaining: ChargeAmounts): ChargeAmounts {
  return fillInOrder(amount, remaining, CHARGE_TYPES);
}

/** User-facing error for a staff-chosen split, or null when valid (mirrors server). */
export function validateChargeSplit(
  amount: number,
  split: ChargeAmounts,
  remaining: ChargeAmounts,
): string | null {
  const P = round2(num(amount));
  if (!(P > 0)) return "Amount must be greater than 0";
  for (const t of CHARGE_TYPES) {
    if (split[t] < -1e-9) return "Allocation amounts cannot be negative";
  }
  if (Math.abs(totalOfCharges(split) - P) > CHARGE_TOLERANCE) {
    return `Split must add up to the payment amount (${formatMoney(P)})`;
  }
  for (const t of CHARGE_TYPES) {
    if (t === "RENT") continue; // Rent absorbs overpayment.
    if (split[t] > remaining[t] + CHARGE_TOLERANCE) {
      return `${CHARGE_LABELS[t]} exceeds what is still owed (${formatMoney(remaining[t])})`;
    }
  }
  return null;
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

export type InvoiceCollectedFields = InvoiceChargeFields & {
  paidAmount?: number | null;
  status?: string | null;
  collected?: Partial<Record<ChargeType, number | null>> | null;
  collectedRent?: number | null;
  collectedDeposit?: number | null;
};

/**
 * Collected amount per charge on an Invoice: server `collected` when present,
 * else legacy collectedRent/collectedDeposit, else rent-first on paidAmount.
 */
export function invoiceCollectedCharges(invoice: InvoiceCollectedFields): ChargeAmounts {
  const fromServer = toChargeAmounts(invoice.collected);
  if (fromServer) return fromServer;
  const charges = invoiceChargeAmounts(invoice);
  if (invoice.collectedRent != null || invoice.collectedDeposit != null) {
    const c = emptyCharges();
    c.RENT = round2(num(invoice.collectedRent));
    c.SECURITY_DEPOSIT = round2(num(invoice.collectedDeposit));
    const rest = round2(num(invoice.paidAmount) - c.RENT - c.SECURITY_DEPOSIT);
    if (rest > 0) {
      const utils = fillInOrder(rest, remainingCharges(charges, c), UTILITY_CHARGE_TYPES);
      for (const t of UTILITY_CHARGE_TYPES) c[t] = utils[t];
    }
    return c;
  }
  if (invoice.status === "PAID") return charges;
  const split = fillInOrder(num(invoice.paidAmount), charges, LEGACY_ORDER);
  return split;
}

export type PaymentSplitFields = PaymentChargeFields & {
  chargeAllocations?: Partial<Record<ChargeType, number | null>> | null;
  rentAllocated?: number | null;
  depositAllocated?: number | null;
};

/**
 * Per-charge split of a Payment from list/detail responses: server
 * `chargeAllocations`, else stored allocated* fields, else legacy
 * rentAllocated/depositAllocated, else all rent.
 */
export function paymentChargeSplit(p: PaymentSplitFields): ChargeAmounts {
  const fromServer = toChargeAmounts(p.chargeAllocations);
  if (fromServer) return fromServer;
  const stored = storedPaymentCharges(p);
  if (stored) return stored;
  const c = emptyCharges();
  if (p.rentAllocated != null || p.depositAllocated != null) {
    c.SECURITY_DEPOSIT = round2(Math.max(0, num(p.depositAllocated)));
    c.RENT =
      p.rentAllocated != null
        ? round2(Math.max(0, p.rentAllocated))
        : round2(Math.max(0, num(p.amount) - c.SECURITY_DEPOSIT));
    return c;
  }
  c.RENT = round2(Math.max(0, num(p.amount)));
  return c;
}
