/**
 * Pure rules for in-house Utility Providers' buying side (no Prisma): the
 * buying-rate margin, Bulk Utility Bills (what the Supplier bills the Company
 * for one Building and period) and their payments.
 */
import { roundMoney } from "@/services/books/journal-rules";

/** A rule the user broke (shown to them as a 400). */
export class BulkUtilityBillError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "BulkUtilityBillError";
    this.statusCode = statusCode;
  }
}

export function bulkUtilityBillRuleMessage(err: unknown): { message: string; status: number } | null {
  return err instanceof BulkUtilityBillError ? { message: err.message, status: err.statusCode } : null;
}

export type UtilityKind = "ELECTRICITY" | "WATER" | "WASTE";
export const isMetered = (type: UtilityKind | string) => type === "ELECTRICITY" || type === "WATER";

const finite = (n: unknown): number | null => {
  if (n === null || n === undefined || n === "") return null;
  const v = typeof n === "number" ? n : Number(n);
  return Number.isFinite(v) ? v : null;
};

// ---------------------------------------------------------------- margin

export type UtilityMargin = {
  /** Selling − buying, per unit (metered) or per Building per period (waste). */
  margin: number;
  /** Margin as a % of the buying rate (0.10 on 0.30 → 33.33). Null when buying is 0. */
  marginPct: number | null;
  /** Tenants are charged less than the Supplier charges the Company. */
  sellingBelowBuying: boolean;
};

/** Profit per unit between the selling and buying rate; null until both are set. */
export function utilityMargin(rates: {
  sellingRate: number | null | undefined;
  buyingRate: number | null | undefined;
}): UtilityMargin | null {
  const selling = finite(rates.sellingRate);
  const buying = finite(rates.buyingRate);
  if (selling === null || buying === null) return null;
  const margin = Math.round((selling - buying) * 1e6) / 1e6;
  return {
    margin,
    marginPct: buying > 0 ? Math.round((margin / buying) * 10000) / 100 : null,
    sellingBelowBuying: selling < buying,
  };
}

/** The selling rate of a provider: ratePerUnit for metered, fixedAmount (per Unit per period) for waste. */
export function sellingRateOf(p: { type: string; ratePerUnit?: number | null; fixedAmount?: number | null }) {
  return isMetered(p.type) ? (p.ratePerUnit ?? null) : (p.fixedAmount ?? null);
}

/** Validate the buying-side settings typed for a provider (rates ≥ 0). */
export function planBuyingSettings(input: { buyingRate?: unknown }): { buyingRate: number | null } {
  const buyingRate = finite(input.buyingRate);
  if (input.buyingRate !== undefined && input.buyingRate !== null && input.buyingRate !== "" && buyingRate === null) {
    throw new BulkUtilityBillError("Buying rate must be a number");
  }
  if (buyingRate !== null && buyingRate < 0) throw new BulkUtilityBillError("Buying rate cannot be negative");
  return { buyingRate };
}

// ---------------------------------------------------------------- bill

/** "YYYY-MM-DD" (UTC calendar day of a date-only value). */
export const dayKey = (d: Date) => d.toISOString().slice(0, 10);

export const periodKeyOf = (start: Date, end: Date) => `${dayKey(start)}..${dayKey(end)}`;

/** Frees the (provider, Building, period) slot for a cancelled bill. */
export const cancelledPeriodKey = (key: string, billId: string) => `${key}:cancelled:${billId}`;

export type BulkBillProvider = {
  id: string;
  type: UtilityKind | string;
  isOwnCompanyUtility: boolean;
  buyingRate: number | null;
  unitLabel: string | null;
  supplierId: string | null;
};

export type BulkBillInput = {
  periodStart: Date;
  periodEnd: Date;
  billDate?: Date | null;
  dueDate?: Date | null;
  /** Main meter usage (metered only). */
  usage?: unknown;
  /** The paper bill total; defaults to the suggested total. */
  totalAmount?: unknown;
  supplierId?: string | null;
  reference?: string | null;
  notes?: string | null;
};

export type BulkBillPlan = {
  utilityType: string;
  periodStart: Date;
  periodEnd: Date;
  periodKey: string;
  billDate: Date;
  dueDate: Date | null;
  usage: number | null;
  unitLabel: string | null;
  buyingRate: number | null;
  suggestedTotal: number | null;
  totalAmount: number;
  balance: number;
  supplierId: string | null;
  reference: string | null;
  notes: string | null;
};

/** What the system pre-fills: usage × buying rate (metered) or the waste buying rate. */
export function suggestedBulkBillTotal(
  type: string,
  buyingRate: number | null | undefined,
  usage: number | null | undefined,
): number | null {
  const rate = finite(buyingRate);
  if (rate === null) return null;
  if (!isMetered(type)) return roundMoney(rate);
  const u = finite(usage);
  if (u === null) return null;
  return roundMoney(u * rate);
}

const text = (v: unknown, max: number) => {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, max) : null;
};

export function planBulkUtilityBill(provider: BulkBillProvider, input: BulkBillInput, now = new Date()): BulkBillPlan {
  if (!provider.isOwnCompanyUtility) {
    throw new BulkUtilityBillError("Bulk Bills are only for in-house Service Providers");
  }
  const { periodStart, periodEnd } = input;
  if (!(periodStart instanceof Date) || Number.isNaN(periodStart.getTime())) {
    throw new BulkUtilityBillError("Period start is required");
  }
  if (!(periodEnd instanceof Date) || Number.isNaN(periodEnd.getTime())) {
    throw new BulkUtilityBillError("Period end is required");
  }
  if (periodEnd.getTime() < periodStart.getTime()) {
    throw new BulkUtilityBillError("Period end must be on or after the period start");
  }

  const metered = isMetered(provider.type);
  let usage: number | null = null;
  if (metered) {
    usage = finite(input.usage);
    if (usage === null) throw new BulkUtilityBillError("Enter the main meter usage");
    if (usage < 0) throw new BulkUtilityBillError("Usage cannot be negative");
    usage = Math.round(usage * 1000) / 1000;
  }
  const buyingRate = finite(provider.buyingRate);
  const suggestedTotal = suggestedBulkBillTotal(provider.type, buyingRate, usage);

  const typed = finite(input.totalAmount);
  if (input.totalAmount !== undefined && input.totalAmount !== null && input.totalAmount !== "" && typed === null) {
    throw new BulkUtilityBillError("Total must be a number");
  }
  // A typed total is in cents, or refused (never rounded); the suggested one is worked out here and rounded once.
  if (typed !== null && roundMoney(typed) !== typed) throw new BulkUtilityBillError("Total must be a number with at most two decimals");
  const totalAmount = roundMoney(typed ?? suggestedTotal ?? 0);
  if (totalAmount <= 0) {
    throw new BulkUtilityBillError(
      metered && suggestedTotal === null
        ? "Enter the bill total (no buying rate is set for this Service Provider)"
        : "The bill total must be more than zero",
    );
  }

  const billDate = input.billDate ?? now;
  if (Number.isNaN(billDate.getTime())) throw new BulkUtilityBillError("Bill date is invalid");
  const dueDate = input.dueDate ?? null;
  if (dueDate && Number.isNaN(dueDate.getTime())) throw new BulkUtilityBillError("Due date is invalid");

  return {
    utilityType: provider.type,
    periodStart,
    periodEnd,
    periodKey: periodKeyOf(periodStart, periodEnd),
    billDate,
    dueDate,
    usage,
    unitLabel: metered ? (provider.unitLabel ?? null) : null,
    buyingRate,
    suggestedTotal,
    totalAmount,
    balance: totalAmount,
    supplierId: input.supplierId || provider.supplierId || null,
    reference: text(input.reference, 120),
    notes: text(input.notes, 2000),
  };
}

/** Two periods overlap when each starts on or before the other ends (day precision). */
export function periodsOverlap(a: { periodStart: Date; periodEnd: Date }, b: { periodStart: Date; periodEnd: Date }) {
  return dayKey(a.periodStart) <= dayKey(b.periodEnd) && dayKey(b.periodStart) <= dayKey(a.periodEnd);
}

// ---------------------------------------------------------------- status / payment

export type BulkBillStatus = "UNPAID" | "PART_PAID" | "PAID" | "CANCELLED";

/** A bill's paid amount, balance and status from its active payments. */
export function bulkBillTotals(bill: { totalAmount: number; cancelled?: boolean }, activePayments: { amount: number }[]) {
  const paidAmount = roundMoney(activePayments.reduce((s, p) => s + p.amount, 0));
  const balance = roundMoney(Math.max(bill.totalAmount - paidAmount, 0));
  const status: BulkBillStatus = bill.cancelled
    ? "CANCELLED"
    : paidAmount <= 0
      ? "UNPAID"
      : balance <= 0
        ? "PAID"
        : "PART_PAID";
  return { paidAmount, balance, status };
}

/** A payment of `amount` on a bill: more than zero, never more than its balance. */
export function planBulkBillPayment(
  bill: { status: BulkBillStatus | string; balance: number },
  input: { amount: unknown; accountId?: string | null },
  formatMoney: (n: number) => string = (n) => n.toFixed(2),
): { amount: number; balanceAfter: number } {
  if (bill.status === "CANCELLED") throw new BulkUtilityBillError("This bill is cancelled");
  if (bill.status === "PAID" || roundMoney(bill.balance) <= 0) {
    throw new BulkUtilityBillError("This bill is already paid");
  }
  if (!input.accountId) throw new BulkUtilityBillError("Choose the Cash & Bank Account it is paid from");
  const typed = finite(input.amount) ?? 0;
  if (roundMoney(typed) !== typed) throw new BulkUtilityBillError("The amount must be a number with at most two decimals");
  const amount = typed;
  if (amount <= 0) throw new BulkUtilityBillError("Enter an amount more than zero");
  if (amount > roundMoney(bill.balance)) {
    throw new BulkUtilityBillError(
      `The amount is more than the balance of ${formatMoney(roundMoney(bill.balance))}`,
    );
  }
  return { amount, balanceAfter: roundMoney(bill.balance - amount) };
}

/** A bill can be cancelled only while it has no active payments. */
export function assertBulkBillCancellable(bill: { status: string }, activePaymentCount: number) {
  if (bill.status === "CANCELLED") throw new BulkUtilityBillError("This bill is already cancelled", 409);
  if (activePaymentCount > 0) {
    throw new BulkUtilityBillError("This bill has payments. Cancel its payments first.");
  }
}

/** Unpaid past its due date. */
export function isBulkBillOverdue(
  bill: { status: string; balance: number; dueDate: Date | null },
  now = new Date(),
): boolean {
  return (
    bill.status !== "CANCELLED" &&
    bill.balance > 0 &&
    !!bill.dueDate &&
    dayKey(bill.dueDate) < dayKey(now)
  );
}
