/**
 * Pure rules for automated rent Reminders driven by unpaid Invoices
 * (ADR 0001: Invoices are the only way rent is paid).
 *
 * Date handling: an Invoice `dueDate` is a calendar date stored at UTC
 * midnight, so its day is read in UTC. "Today" is the Company's local date.
 */

import { toCents } from "@/services/books/journal-rules";

export type InvoiceStatusLike =
  | "PENDING"
  | "PARTIALLY_PAID"
  | "PAID"
  | "OVERDUE"
  | "CANCELLED";

const OPEN_STATUSES: ReadonlySet<string> = new Set([
  "PENDING",
  "PARTIALLY_PAID",
  "OVERDUE",
]);

/** Local sending window for automated Reminders (hours, company timezone). */
const FIRST_REMINDER_HOUR = 8;
const LAST_REMINDER_HOUR = 20;

/** Overdue Reminders go out the day after the due date, then every N days. */
export const OVERDUE_REMINDER_INTERVAL_DAYS = 7;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function zonedParts(date: Date, timeZone: string) {
  const format = (tz: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = format(timeZone || "UTC");
  } catch {
    parts = format("UTC");
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    key: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number(get("hour")),
  };
}

/** `YYYY-MM-DD` of `date` in `timeZone` (UTC when the zone is invalid). */
export function localDateKey(date: Date, timeZone: string): string {
  return zonedParts(date, timeZone).key;
}

/** Hour 0–23 of `date` in `timeZone`. */
export function localHour(date: Date, timeZone: string): number {
  return zonedParts(date, timeZone).hour;
}

export function isReminderHour(hour: number): boolean {
  return hour >= FIRST_REMINDER_HOUR && hour <= LAST_REMINDER_HOUR;
}

function dueDateKey(dueDate: Date): string {
  return dueDate.toISOString().slice(0, 10);
}

/** Whole days from `fromKey` to `toKey` (both `YYYY-MM-DD`). */
function daysBetween(fromKey: string, toKey: string): number {
  return Math.round(
    (Date.parse(`${toKey}T00:00:00Z`) - Date.parse(`${fromKey}T00:00:00Z`)) /
      MS_PER_DAY,
  );
}

/** Unpaid: an open status with money still owed - at least a cent (a stored float tail is nothing owed). */
export function isInvoiceOpen(invoice: {
  status: string;
  balance: number;
}): boolean {
  return OPEN_STATUSES.has(invoice.status) && toCents(invoice.balance) > 0;
}

/**
 * Days-before-due when today is one of the configured rent reminder days,
 * otherwise null.
 */
export function dueReminderOffset(input: {
  dueDate: Date;
  todayKey: string;
  reminderDays: number[];
}): number | null {
  const daysUntilDue = daysBetween(input.todayKey, dueDateKey(input.dueDate));
  if (daysUntilDue < 0) return null;
  return input.reminderDays.includes(daysUntilDue) ? daysUntilDue : null;
}

/**
 * Days overdue when an overdue Reminder is due today (1, 8, 15, …),
 * otherwise null.
 */
export function overdueReminderDay(input: {
  dueDate: Date;
  todayKey: string;
}): number | null {
  const daysOverdue = daysBetween(dueDateKey(input.dueDate), input.todayKey);
  if (daysOverdue < 1) return null;
  return (daysOverdue - 1) % OVERDUE_REMINDER_INTERVAL_DAYS === 0
    ? daysOverdue
    : null;
}

/**
 * A PENDING Invoice with a balance becomes OVERDUE once its due date has
 * passed. PARTIALLY_PAID stays as is — overdue is shown as a badge there
 * (see `computeInvoiceStatus`).
 */
export function shouldMarkOverdue(
  invoice: { status: string; balance: number; dueDate: Date },
  todayKey: string,
): boolean {
  return (
    invoice.status === "PENDING" &&
    toCents(invoice.balance) > 0 &&
    dueDateKey(invoice.dueDate) < todayKey
  );
}

/** Dedupe key for a rent-due Reminder (one per invoice per reminder day). */
export function invoiceDueReminderKey(
  invoiceId: string,
  daysBefore: number,
): string {
  return `invoice_due:${invoiceId}:d${daysBefore}`;
}

/** Dedupe key for an overdue Reminder (one per invoice per calendar day). */
export function invoiceOverdueReminderKey(
  invoiceId: string,
  todayKey: string,
): string {
  return `invoice_overdue:${invoiceId}:day:${todayKey}`;
}
