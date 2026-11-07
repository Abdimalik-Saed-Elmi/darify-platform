/**
 * The due date of a periodic charge: the Company's due day of the period's
 * first month, never before a given date. Module-neutral date arithmetic.
 *
 * Lifted unchanged from src/services/financial/invoice-dates.ts (pm) in brief 8,
 * so a levy falls due exactly as a rent Invoice does. invoice-dates.ts keeps
 * its names (invoiceDueDate, normalizeInvoiceDueDay) and calls this.
 */

export const DEFAULT_DUE_DAY = 5;

/** A Company's due day clamped to 1–28 (default the 5th). */
export function normalizeDueDay(day: number | null | undefined): number {
  const n = Number(day);
  if (day == null || !Number.isFinite(n)) return DEFAULT_DUE_DAY;
  return Math.min(28, Math.max(1, Math.floor(n)));
}

export function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

/**
 * The due day of the month of `periodMonth` (e.g. the period start), never
 * before `notBefore` (e.g. a lease start).
 */
export function periodDueDate(input: {
  periodMonth: Date;
  dueDay: number | null | undefined;
  notBefore?: Date | null;
}): Date {
  const day = normalizeDueDay(input.dueDay);
  const due = new Date(input.periodMonth.getFullYear(), input.periodMonth.getMonth(), day, 0, 0, 0, 0);
  if (input.notBefore) {
    const start = startOfLocalDay(input.notBefore);
    if (start.getTime() > due.getTime()) return start;
  }
  return due;
}
