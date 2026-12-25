/**
 * Pure Owner Invoice rules (no Prisma) — CONTEXT.md "Owner Invoice",
 * "Owner Invoice Payment", ADR 0004.
 *
 * Dates: an Owner Invoice period is a calendar month stored as UTC midnight
 * of its first and last day; day comparisons use the UTC `YYYY-MM-DD` key.
 */

import { toCents } from "@/services/books/journal-rules";

export type OwnerInvoiceStatus =
  | "PENDING"
  | "PARTIALLY_PAID"
  | "PAID"
  | "OVERDUE"
  | "CANCELLED";

export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------- periods

export type MonthPeriod = {
  /** "YYYY-MM" */
  key: string;
  start: Date;
  end: Date;
};

const MONTH_KEY_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Calendar month for "YYYY-MM" (UTC midnight of the first and last day). */
export function monthPeriod(monthKey: string): MonthPeriod {
  const m = MONTH_KEY_RE.exec(monthKey.trim());
  if (!m) throw new Error(`Invalid month "${monthKey}" (expected YYYY-MM)`);
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  return {
    key: `${m[1]}-${m[2]}`,
    start: new Date(Date.UTC(year, month, 1)),
    end: new Date(Date.UTC(year, month + 1, 0)),
  };
}

export function isMonthKey(value: string): boolean {
  return MONTH_KEY_RE.test(value.trim());
}

/** UTC calendar day key "YYYY-MM-DD". */
export function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** periodKey stored on a cancelled Owner Invoice, freeing the period for a re-issue. */
export function cancelledPeriodKey(periodKey: string, invoiceId: string): string {
  return `${periodKey.split(":")[0]}:cancelled:${invoiceId}`;
}

/** Default due date: the 10th of the period month. */
export function defaultDueDate(period: MonthPeriod): Date {
  return new Date(
    Date.UTC(period.start.getUTCFullYear(), period.start.getUTCMonth(), 10),
  );
}

// ---------------------------------------------------------------- ownership

export type OwnershipSpan = {
  ownerId: string;
  unitId: string;
  startDate: Date;
  endDate: Date | null;
  isActive: boolean;
  isDeleted?: boolean;
};

/**
 * Whether an Ownership covered `day`: started on or before it and had not
 * ended by it (an Ownership ending on `day` belongs to the next Owner). An
 * inactive Ownership without an end date ended at an unknown time, so it is
 * never counted.
 */
export function ownershipHeldOn(o: OwnershipSpan, day: Date): boolean {
  if (o.isDeleted) return false;
  const d = dayKey(day);
  if (dayKey(o.startDate) > d) return false;
  if (o.endDate) return dayKey(o.endDate) > d;
  return o.isActive;
}

/**
 * The Owner of each Unit on `day` (ADR 0004: the Owner holding the Unit on
 * the first day of the period is billed the full month). When bad data leaves
 * two Ownerships covering the day, the most recently started one wins so a
 * Unit is never billed twice.
 */
export function ownersOnDay<T extends OwnershipSpan>(
  ownerships: T[],
  day: Date,
): Map<string, T> {
  const byUnit = new Map<string, T>();
  for (const o of ownerships) {
    if (!ownershipHeldOn(o, day)) continue;
    const current = byUnit.get(o.unitId);
    if (!current || o.startDate.getTime() > current.startDate.getTime()) {
      byUnit.set(o.unitId, o);
    }
  }
  return byUnit;
}

/** Unit ids each Owner held on `day`, keyed by ownerId. */
export function unitsByOwnerOnDay(
  ownerships: OwnershipSpan[],
  day: Date,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const o of ownersOnDay(ownerships, day).values()) {
    const list = out.get(o.ownerId) ?? [];
    list.push(o.unitId);
    out.set(o.ownerId, list);
  }
  return out;
}

// ---------------------------------------------------------------- lines

export type LineInput = {
  unitTypeName: string;
  rate: number;
  amount: number;
};

export type SummaryRow = {
  /** e.g. "Owner Service Charge — 2+1" */
  description: string;
  unitTypeName: string;
  rate: number;
  units: number;
  amount: number;
};

export const NO_UNIT_TYPE_LABEL = "No unit type";

/**
 * Page-1 PDF summary: lines grouped by Unit Type + rate, in first-seen order
 * within each type, types alphabetical.
 */
export function summarizeLines(lines: LineInput[]): {
  rows: SummaryRow[];
  totalUnits: number;
  totalAmount: number;
} {
  const groups = new Map<string, SummaryRow>();
  for (const line of lines) {
    const typeName = line.unitTypeName?.trim() || NO_UNIT_TYPE_LABEL;
    const rate = roundMoney(line.rate);
    const key = `${typeName}\u0000${rate}`;
    let row = groups.get(key);
    if (!row) {
      row = {
        description: `Owner Service Charge — ${typeName}`,
        unitTypeName: typeName,
        rate,
        units: 0,
        amount: 0,
      };
      groups.set(key, row);
    }
    row.units += 1;
    row.amount = roundMoney(row.amount + line.amount);
  }
  const rows = [...groups.values()].sort(
    (a, b) =>
      a.unitTypeName.localeCompare(b.unitTypeName, undefined, { numeric: true }) ||
      a.rate - b.rate,
  );
  return {
    rows,
    totalUnits: lines.length,
    totalAmount: roundMoney(lines.reduce((s, l) => s + l.amount, 0)),
  };
}

/** "45 units" / "1 unit" */
export function unitCountLabel(n: number): string {
  return `${n} unit${n === 1 ? "" : "s"}`;
}

export type LineValidationInput = {
  unitId: string;
  rate: number | null | undefined;
};

/** Problems that block saving an Owner Invoice's lines. */
export function validateLines(lines: LineValidationInput[]): string | null {
  if (!lines.length) return "Add at least one unit";
  const seen = new Set<string>();
  for (const l of lines) {
    if (seen.has(l.unitId)) return "A unit appears on more than one line";
    seen.add(l.unitId);
    if (l.rate == null || !Number.isFinite(l.rate) || l.rate < 0) {
      return "Every line needs a rate (enter units without a rate manually)";
    }
  }
  const total = lines.reduce((s, l) => s + (l.rate ?? 0), 0);
  if (!(total > 0)) return "Total must be greater than zero";
  return null;
}

/** MANUAL when staff changed the resolved rate. */
export function lineRateSource(
  resolved: { amount: number | null; source: string },
  rate: number,
): string {
  if (resolved.amount != null && Math.abs(resolved.amount - rate) < 0.005) {
    return resolved.source;
  }
  return "MANUAL";
}

// ---------------------------------------------------------------- status

/**
 * Same as tenant Invoices (`computeInvoiceStatus`): PAID / PARTIALLY_PAID by
 * money; an unpaid Owner Invoice is OVERDUE once its due day has passed.
 * PARTIALLY_PAID stays as is — overdue shows as a badge there.
 */
export function computeOwnerInvoiceStatus(input: {
  totalAmount: number;
  paidAmount: number;
  dueDate: Date;
  cancelled?: boolean;
  now?: Date;
}): OwnerInvoiceStatus {
  if (input.cancelled) return "CANCELLED";
  // In cents, as computeInvoiceStatus is: paid to the cent is PAID, and a stored float tail decides nothing.
  if (toCents(input.paidAmount) >= toCents(input.totalAmount)) return "PAID";
  if (input.paidAmount > 0) return "PARTIALLY_PAID";
  const today = dayKey(input.now ?? new Date());
  return dayKey(input.dueDate) < today ? "OVERDUE" : "PENDING";
}

/** Past due with money still owed (badge for PARTIALLY_PAID too). */
export function isOwnerInvoicePastDue(
  invoice: { status: string; balance: number; dueDate: Date },
  now: Date = new Date(),
): boolean {
  if (invoice.status === "CANCELLED" || invoice.status === "PAID") return false;
  return toCents(invoice.balance) > 0 && dayKey(invoice.dueDate) < dayKey(now);
}

export function recomputeTotals(input: {
  totalAmount: number;
  activePaymentAmounts: number[];
}): { paidAmount: number; balance: number } {
  const paidAmount = roundMoney(
    input.activePaymentAmounts.reduce((s, a) => s + a, 0),
  );
  return {
    paidAmount,
    balance: roundMoney(Math.max(input.totalAmount - paidAmount, 0)),
  };
}

// ---------------------------------------------------------------- payments

/**
 * Most that can be paid "From owner balance": the Owner Ledger balance,
 * never more than what is still owed on the Owner Invoice.
 */
export function maxFromOwnerBalance(input: {
  invoiceBalance: number;
  ownerBalance: number;
}): number {
  return roundMoney(
    Math.max(0, Math.min(input.invoiceBalance, input.ownerBalance)),
  );
}

export type PaymentCheck =
  | { ok: true }
  | { ok: false; error: string };

export function checkPaymentAmount(input: {
  amount: number;
  invoiceBalance: number;
  source: "OWNER_BALANCE" | "ACCOUNT";
  ownerBalance?: number;
  /** The asker is not given the Owner's balance: a refusal for it names no figure. */
  ownerBalanceWithheld?: boolean;
  formatMoney?: (n: number) => string;
}): PaymentCheck {
  const fmt = input.formatMoney ?? ((n: number) => n.toFixed(2));
  const amount = roundMoney(input.amount);
  if (!(amount > 0)) return { ok: false, error: "Amount must be greater than zero" };
  if (amount > roundMoney(input.invoiceBalance) + 0.001) {
    return {
      ok: false,
      error: `Amount is more than the ${fmt(input.invoiceBalance)} still owed`,
    };
  }
  if (input.source === "OWNER_BALANCE") {
    const cap = maxFromOwnerBalance({
      invoiceBalance: input.invoiceBalance,
      ownerBalance: input.ownerBalance ?? 0,
    });
    if (amount > cap + 0.001) {
      return {
        ok: false,
        error: input.ownerBalanceWithheld
          ? "The owner's balance is not enough for this payment"
          : `Only ${fmt(Math.max(0, input.ownerBalance ?? 0))} is available in the owner's balance`,
      };
    }
  }
  return { ok: true };
}

/** Cancelling an Owner Invoice is refused while it has active payments. */
export function canCancelOwnerInvoice(input: {
  status: string;
  activePaymentCount: number;
}): PaymentCheck {
  if (input.status === "CANCELLED") {
    return { ok: false, error: "Owner invoice is already cancelled" };
  }
  if (input.activePaymentCount > 0) {
    return {
      ok: false,
      error:
        "Cancel this owner invoice's payments first — an owner invoice with active payments cannot be cancelled",
    };
  }
  return { ok: true };
}

// ---------------------------------------------------------------- numbering

/**
 * Next number in a `PREFIX-YYYY-NNNN` sequence given the highest existing
 * number for that prefix and year (null when none).
 */
export function nextSequenceNumber(
  prefix: string,
  year: number,
  lastNumber: string | null,
): string {
  const head = `${prefix}-${year}-`;
  let seq = 0;
  if (lastNumber?.startsWith(head)) {
    const n = Number(lastNumber.slice(head.length));
    if (Number.isFinite(n)) seq = n;
  }
  return `${head}${String(seq + 1).padStart(4, "0")}`;
}

/** Highest sequence among numbers (string sort breaks past 9999). */
export function highestSequenceNumber(
  prefix: string,
  year: number,
  numbers: string[],
): string | null {
  const head = `${prefix}-${year}-`;
  let best: string | null = null;
  let bestN = -1;
  for (const num of numbers) {
    if (!num.startsWith(head)) continue;
    const n = Number(num.slice(head.length));
    if (Number.isFinite(n) && n > bestN) {
      bestN = n;
      best = num;
    }
  }
  return best;
}
