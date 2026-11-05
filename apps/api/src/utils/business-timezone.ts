/**
 * Business-calendar timezone helpers.
 *
 * Invoice/schedule `periodStartDate` values are stored via date-fns `startOfDay`
 * in whatever TZ the process used when writing (often Africa/Mogadishu UTC+3):
 *   2026-09-01T00:00+03:00 → 2026-08-31T21:00:00.000Z
 *
 * Server-local `getMonth()` / `new Date(y, m-1, 1)` break on UTC deploys:
 * that instant becomes August, and September Prisma ranges miss most rows.
 *
 * Always attribute billing months in a fixed business TZ (default Mogadishu).
 */

export const DEFAULT_BUSINESS_TIMEZONE = "Africa/Mogadishu";

export function getBusinessTimezone(): string {
  const fromEnv = process.env.BUSINESS_TZ?.trim();
  return fromEnv || DEFAULT_BUSINESS_TIMEZONE;
}

export type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

/** Calendar parts for `date` in IANA `timeZone` (hour 0–23). */
export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: timeZone || "UTC",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  });
  const parts = fmt.formatToParts(date);
  const num = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? NaN);
  let hour = num("hour");
  if (hour === 24) hour = 0;
  return {
    year: num("year"),
    month: num("month"),
    day: num("day"),
    hour,
    minute: num("minute"),
    second: num("second"),
  };
}

/** Convert a wall-clock time in `timeZone` to a UTC Date. */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  ms: number,
  timeZone: string,
): Date {
  let utc = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  for (let i = 0; i < 3; i++) {
    const p = getZonedParts(new Date(utc), timeZone);
    const asUtc = Date.UTC(
      p.year,
      p.month - 1,
      p.day,
      p.hour,
      p.minute,
      p.second,
      0,
    );
    const wanted = Date.UTC(year, month - 1, day, hour, minute, second, ms);
    utc += wanted - asUtc;
  }
  return new Date(utc);
}

/** YYYY-MM for `date` in the business timezone. */
export function businessCalendarMonthKey(
  date: Date,
  timeZone: string = getBusinessTimezone(),
): string {
  const { year, month } = getZonedParts(date, timeZone || "UTC");
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** Inclusive UTC range covering one calendar month in `timeZone`. */
export function businessMonthDateRange(
  year: number,
  month: number,
  timeZone: string = getBusinessTimezone(),
): { from: Date; to: Date } {
  const tz = timeZone || "UTC";
  const from = zonedTimeToUtc(year, month, 1, 0, 0, 0, 0, tz);
  // Prefer start-of-next-month - 1ms: wall-clock 23:59:59.999 is fragile under
  // iterative TZ correction (ms aren't in formatToParts).
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextStart = zonedTimeToUtc(nextYear, nextMonth, 1, 0, 0, 0, 0, tz);
  return { from, to: new Date(nextStart.getTime() - 1) };
}

/** Inclusive UTC range covering a full calendar year in `timeZone`. */
export function businessYearDateRange(
  year: number,
  timeZone: string = getBusinessTimezone(),
): { from: Date; to: Date } {
  const tz = timeZone || "UTC";
  const from = zonedTimeToUtc(year, 1, 1, 0, 0, 0, 0, tz);
  const nextStart = zonedTimeToUtc(year + 1, 1, 1, 0, 0, 0, 0, tz);
  return { from, to: new Date(nextStart.getTime() - 1) };
}

/** Current YYYY-MM in the business timezone. */
export function currentBusinessMonthKey(
  now: Date = new Date(),
  timeZone: string = getBusinessTimezone(),
): string {
  return businessCalendarMonthKey(now, timeZone);
}

/** Inclusive end of the current calendar month in `timeZone`. */
export function endOfCurrentMonthInTimezone(
  now: Date,
  timeZone: string,
): Date {
  const { year, month } = getZonedParts(now, timeZone || "UTC");
  return businessMonthDateRange(year, month, timeZone || "UTC").to;
}

export function isSameLocalMonth(
  a: Date,
  b: Date,
  timeZone: string,
): boolean {
  const pa = getZonedParts(a, timeZone || "UTC");
  const pb = getZonedParts(b, timeZone || "UTC");
  return pa.year === pb.year && pa.month === pb.month;
}
