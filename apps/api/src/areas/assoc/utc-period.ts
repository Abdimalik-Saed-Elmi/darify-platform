/**
 * Levy periods in UTC calendar days (brief 9 AS, A1 C-8).
 *
 * Section B stores effective dates at UTC midnight and core `ownersForPeriod` keys days in UTC; E's
 * statements and reconciliation work in UTC days. Section C held its periods at process-local
 * midnight, which agrees with them only when the process runs at UTC. These helpers keep the SHARED
 * billing-window rule (`calendarPeriodContainingMonths`, lifted from pm) and the shared due-date rule
 * (`periodDueDate`) as the only implementations: they run them on the calendar date in a local frame
 * and read the answer's calendar date back at UTC midnight. No period arithmetic is re-implemented
 * here, so the windows cannot diverge from PM's; only the frame changes.
 */
import { calendarPeriodContainingMonths } from "@/utils/calendar-period";
import { periodDueDate } from "@/utils/due-date";

/** UTC midnight of the UTC calendar day `date` falls on. */
export function utcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/** "YYYY-MM-DD" -> UTC midnight, or null when it is not a real calendar date. */
export function parseUtcDay(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? d : null;
}

const toLocalFrame = (utc: Date) => new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
const fromLocalFrame = (local: Date) => new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()));

/** The calendar billing window of `months` containing the UTC day of `date`, both ends at UTC midnight (inclusive). */
export function utcPeriodContainingMonths(date: Date, months: number): { periodStart: Date; periodEnd: Date } | null {
  const bounds = calendarPeriodContainingMonths(toLocalFrame(utcDay(date)), months);
  return bounds ? { periodStart: fromLocalFrame(bounds.periodStart), periodEnd: fromLocalFrame(bounds.periodEnd) } : null;
}

/** PM's due date for a period starting on the UTC day `periodStart`, at UTC midnight. */
export function utcPeriodDueDate(periodStart: Date, dueDay: number | null | undefined): Date {
  return fromLocalFrame(periodDueDate({ periodMonth: toLocalFrame(utcDay(periodStart)), dueDay }));
}

/** "YYYY-MM" of every calendar month the inclusive UTC-day period touches (budget overlap claims, A1 C-3). */
export function monthsOfPeriod(periodStart: Date, periodEnd: Date): string[] {
  const out: string[] = [];
  let y = periodStart.getUTCFullYear();
  let m = periodStart.getUTCMonth();
  const endKey = periodEnd.getUTCFullYear() * 12 + periodEnd.getUTCMonth();
  while (y * 12 + m <= endKey) {
    out.push(`${y}-${String(m + 1).padStart(2, "0")}`);
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
  }
  return out;
}
