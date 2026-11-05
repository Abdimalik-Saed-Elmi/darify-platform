/**
 * Billing Periods of the charges on an Invoice. The Invoice's own
 * periodStartDate/periodEndDate is the rent period; each Utility Charge carries
 * its own period (e.g. rent September, electricity August).
 */

import {
  CHARGE_LABELS,
  UTILITY_CHARGE_TYPES,
  invoiceChargeAmounts,
  type ChargeType,
  type InvoiceChargeFields,
} from "@/lib/charges";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type DateInput = string | Date | null | undefined;

function toDate(input: DateInput): Date | null {
  if (!input) return null;
  if (input instanceof Date) return Number.isNaN(input.getTime()) ? null : input;
  // A bare "yyyy-MM-dd" is a local calendar day, not UTC midnight.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(input);
  return Number.isNaN(d.getTime()) ? null : d;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Local calendar day as "yyyy-MM-dd". */
export function toYmd(input: DateInput): string {
  const d = toDate(input);
  if (!d) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "01 Aug 2026" (fixed month names — no locale "Sept" surprises in PDFs). */
export function formatPeriodDate(input: DateInput): string {
  const d = toDate(input);
  if (!d) return "—";
  return `${pad(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** "01 Aug 2026 – 31 Aug 2026". */
export function formatPeriodRange(start: DateInput, end: DateInput): string {
  return `${formatPeriodDate(start)} – ${formatPeriodDate(end)}`;
}

function isLastDayOfMonth(d: Date): boolean {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getDate() === 1;
}

/**
 * Short label: "Aug 2026" for one whole month, "Jul – Sep 2026" /
 * "Dec 2026 – Feb 2027" for whole months, otherwise the full date range.
 */
export function formatPeriodShort(start: DateInput, end: DateInput): string {
  const s = toDate(start);
  const e = toDate(end);
  if (!s || !e) return "—";
  if (s.getDate() === 1 && isLastDayOfMonth(e)) {
    const sm = `${MONTHS[s.getMonth()]}`;
    const em = `${MONTHS[e.getMonth()]} ${e.getFullYear()}`;
    if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth()) return em;
    if (s.getFullYear() === e.getFullYear()) return `${sm} – ${em}`;
    return `${sm} ${s.getFullYear()} – ${em}`;
  }
  return formatPeriodRange(s, e);
}

/** First and last day ("yyyy-MM-dd") of the month "yyyy-MM". */
export function monthBounds(month: string): { start: string; end: string } {
  const [y, m] = month.split("-").map(Number);
  return { start: toYmd(new Date(y, m - 1, 1)), end: toYmd(new Date(y, m, 0)) };
}

/** "yyyy-MM" of a day, shifted by `offset` months. */
export function monthOf(input: DateInput, offset = 0): string {
  const d = toDate(input) ?? new Date();
  const shifted = new Date(d.getFullYear(), d.getMonth() + offset, 1);
  return `${shifted.getFullYear()}-${pad(shifted.getMonth() + 1)}`;
}

/** "Sep 2026" for "2026-09". */
export function formatMonthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  return `${MONTHS[m - 1]} ${y}`;
}

/**
 * Month choices around a month ("yyyy-MM"): `before` months earlier through
 * `after` months later, oldest first — e.g. Jun 2026 … Mar 2027 for Oct 2026.
 */
export function monthOptions(
  around: string,
  before = 4,
  after = 5,
): Array<{ value: string; label: string }> {
  const out: Array<{ value: string; label: string }> = [];
  const [y, m] = around.split("-").map(Number);
  for (let i = -before; i <= after; i++) {
    const value = monthOf(new Date(y, m - 1, 1), i);
    out.push({ value, label: formatMonthLabel(value) });
  }
  return out;
}

/** Default Invoice Due Day of a company (the 5th). */
export const DEFAULT_INVOICE_DUE_DAY = 5;

/**
 * Due date ("yyyy-MM-dd") of an Invoice for a month: the Company's Invoice Due
 * Day of that month (clamped 1–28), never before `notBefore` (lease start).
 */
export function invoiceDueDateFor(
  month: string,
  dueDay: number | null | undefined,
  notBefore?: string | null,
): string {
  const day = Math.min(28, Math.max(1, Math.floor(Number(dueDay ?? DEFAULT_INVOICE_DUE_DAY)) || DEFAULT_INVOICE_DUE_DAY));
  const [y, m] = month.split("-").map(Number);
  const due = toYmd(new Date(y, m - 1, day));
  const floor = notBefore ? toYmd(notBefore) : "";
  return floor && floor > due ? floor : due;
}

/** The "yyyy-MM" when start–end is exactly one calendar month, else null. */
export function wholeMonthOf(start: string, end: string): string | null {
  if (!start || !end) return null;
  const month = start.slice(0, 7);
  const b = monthBounds(month);
  return b.start === start && b.end === end ? month : null;
}

// ---------------------------------------------------------------------------
// Per-charge periods of a saved Invoice
// ---------------------------------------------------------------------------

export type ChargePeriodCharge = {
  type: string;
  periodStart?: string | Date | null;
  periodEnd?: string | Date | null;
};

/** One rent Billing Period on an Invoice that carries several (back rent + current). */
export type InvoiceRentPeriod = {
  periodStart: string;
  periodEnd: string;
  dueDate?: string | null;
  amount: number;
  kind: "BACK_RENT" | "CURRENT";
};

export type InvoicePeriodFields = InvoiceChargeFields & {
  periodStartDate: string;
  periodEndDate: string;
  utilityCharges?: ChargePeriodCharge[] | null;
  /** Null/absent on invoices with one rent period (the invoice period). */
  rentPeriods?: InvoiceRentPeriod[] | null;
};

export type ChargePeriod = { start: string; end: string };

export type InvoiceRentLine = {
  key: string;
  label: string;
  period: ChargePeriod;
  amount: number;
  kind: InvoiceRentPeriod["kind"];
};

/**
 * One rent line per rent period ("Rent (back rent)" / "Rent"), oldest first;
 * null when the invoice carries a single rent period (show one rent line).
 */
export function invoiceRentLines(
  invoice: Pick<InvoicePeriodFields, "rentPeriods">,
): InvoiceRentLine[] | null {
  const periods = (invoice.rentPeriods ?? []).filter((p) => p && p.periodStart && p.periodEnd);
  if (periods.length === 0) return null;
  return [...periods]
    .sort((a, b) => toYmd(a.periodStart).localeCompare(toYmd(b.periodStart)))
    .map((p, i) => ({
      key: `rent-${i}`,
      label: p.kind === "BACK_RENT" ? "Rent (back rent)" : "Rent",
      period: { start: toYmd(p.periodStart), end: toYmd(p.periodEnd) },
      amount: Number(p.amount) || 0,
      kind: p.kind,
    }));
}

/**
 * Billing Period of each charge on an Invoice: rent = the invoice period; a
 * utility = the span of its Utility Charges (falls back to the invoice period
 * on invoices without charge records). Deposit has no period.
 */
export function invoiceChargePeriods(
  invoice: InvoicePeriodFields,
): Partial<Record<ChargeType, ChargePeriod>> {
  const charges = invoiceChargeAmounts(invoice);
  const invoicePeriod = { start: toYmd(invoice.periodStartDate), end: toYmd(invoice.periodEndDate) };
  const out: Partial<Record<ChargeType, ChargePeriod>> = {};
  const rentLines = invoiceRentLines(invoice);
  if (charges.RENT > 0) {
    // Several rent periods: rent covers their span (earliest start → latest end).
    out.RENT = rentLines
      ? {
          start: rentLines.map((l) => l.period.start).sort()[0],
          end: rentLines.map((l) => l.period.end).sort()[rentLines.length - 1],
        }
      : invoicePeriod;
  }
  for (const t of UTILITY_CHARGE_TYPES) {
    if (!(charges[t] > 0)) continue;
    const own = (invoice.utilityCharges ?? []).filter(
      (c) => c.type === t && c.periodStart && c.periodEnd,
    );
    if (own.length === 0) {
      out[t] = invoicePeriod;
      continue;
    }
    const starts = own.map((c) => toYmd(c.periodStart)).sort();
    const ends = own.map((c) => toYmd(c.periodEnd)).sort();
    out[t] = { start: starts[0], end: ends[ends.length - 1] };
  }
  return out;
}

function samePeriod(a: ChargePeriod, b: ChargePeriod): boolean {
  return a.start === b.start && a.end === b.end;
}

/** True when some charge covers a different period than the invoice period. */
export function hasMixedChargePeriods(invoice: InvoicePeriodFields): boolean {
  const invoicePeriod = { start: toYmd(invoice.periodStartDate), end: toYmd(invoice.periodEndDate) };
  return Object.values(invoiceChargePeriods(invoice)).some((p) => p && !samePeriod(p, invoicePeriod));
}

export type PeriodSummaryPart = { label: string; period: string };

/**
 * Period summary of an Invoice: [{Rent, Sep 2026}, {Utilities, Aug 2026}] —
 * utilities grouped when they share one period, a single part when every
 * charge covers the same period.
 */
export function invoicePeriodSummary(invoice: InvoicePeriodFields): PeriodSummaryPart[] {
  const periods = invoiceChargePeriods(invoice);
  const all = Object.values(periods).filter(Boolean) as ChargePeriod[];
  if (all.length === 0 || all.every((p) => samePeriod(p, all[0]))) {
    const p = all[0] ?? { start: toYmd(invoice.periodStartDate), end: toYmd(invoice.periodEndDate) };
    return [{ label: "Period", period: formatPeriodShort(p.start, p.end) }];
  }
  const parts: PeriodSummaryPart[] = [];
  if (periods.RENT) parts.push({ label: "Rent", period: formatPeriodShort(periods.RENT.start, periods.RENT.end) });
  const utilities = UTILITY_CHARGE_TYPES.filter((t) => periods[t]).map((t) => ({ t, p: periods[t]! }));
  if (utilities.length > 0 && utilities.every((u) => samePeriod(u.p, utilities[0].p))) {
    parts.push({ label: "Utilities", period: formatPeriodShort(utilities[0].p.start, utilities[0].p.end) });
  } else {
    for (const u of utilities) {
      parts.push({ label: CHARGE_LABELS[u.t], period: formatPeriodShort(u.p.start, u.p.end) });
    }
  }
  return parts;
}

/** "Rent: Sep 2026 · Utilities: Aug 2026" */
export function formatPeriodSummary(parts: PeriodSummaryPart[]): string {
  return parts.map((p) => `${p.label}: ${p.period}`).join(" · ");
}
