/**
 * Business-calendar time zone helpers (round 10 R10-G1 to G3 and R10-R8 to R11; Brief 15 section A).
 *
 * One source: a Company's day is decided by `Company.timezone` and nothing else. The server-wide
 * `BUSINESS_TZ` setting is retired: no helper here has a default zone, so every caller names the
 * Company's (platform's `companyTimeZone(db, companyId)` reads it).
 *
 * A calendar day is stored as UTC midnight of the Company's date (R10-G3(a)): a date label, not a
 * moment. "Today" and moments (a payment captured from the clock, a posting) go through the zone.
 * So that the existing PM arithmetic (date-fns `startOfDay`, `new Date(y, m, d)`, `getMonth()`)
 * produces those labels on any machine, the process's own zone is pinned to UTC on the first
 * import of this module (`pinProcessZoneToUtc`). Production already ran at UTC; a developer
 * machine at UTC+3 no longer writes 21:00Z "midnights" (round 10 frames (b) and (c)).
 */

import "./process-zone";
import logger from "@/lib/logger";

/** Registration's default, and the zone Somalia preselects (R10-G2, R10-R8(a), R10-R10(a)). */
export const DEFAULT_COMPANY_TIMEZONE = "Africa/Mogadishu";

/** Countries with a decided default zone (R10-R10(a): Somalia preselects Africa/Mogadishu). */
export const COUNTRY_DEFAULT_TIMEZONES: Readonly<Record<string, string>> = Object.freeze({
  Somalia: DEFAULT_COMPANY_TIMEZONE,
  SO: DEFAULT_COMPANY_TIMEZONE,
});

let zoneList: readonly string[] | null = null;

/**
 * The real list (R10-R10(a)): `Intl.supportedValuesOf("timeZone")` plus `UTC`, which ICU leaves
 * out. These are canonical IANA names in their exact case; nothing else is a Company's zone.
 */
export function companyTimeZoneList(): readonly string[] {
  if (!zoneList) {
    // Node 22 has it at runtime; the repo's TypeScript lib (ES2020) does not declare it yet.
    const intl = Intl as unknown as { supportedValuesOf(key: "timeZone"): string[] };
    const names = new Set<string>(intl.supportedValuesOf("timeZone"));
    names.add("UTC");
    zoneList = Object.freeze([...names].sort());
  }
  return zoneList;
}

/**
 * True only for a name on the list, in its exact case. Aliases (an old name the list does not
 * carry), abbreviations ("EAT"), offsets ("+03:00") and another case ("africa/mogadishu") are
 * refused, although ICU itself accepts all of them.
 */
export function isKnownTimeZone(name: string): boolean {
  return companyTimeZoneList().includes(name);
}

/**
 * Ledger review F3 (Brief 15 A): a stored calendar day is a date label (UTC midnight) and is read
 * through the Company's zone in reports, PM month keys and `paymentMonth`. West of UTC that reads
 * the day before, so a new Company may not take such a zone until labels are read by their UTC
 * parts (R10-G3, G4). True when the zone is behind UTC at either solstice of a fixed year (so a
 * DST zone counts on either side).
 */
export function isWestOfUtc(name: string): boolean {
  for (const probe of [Date.UTC(2025, 0, 15, 12), Date.UTC(2025, 6, 15, 12)]) {
    const p = getZonedParts(new Date(probe), name);
    const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    if (wall < probe) return true;
  }
  return false;
}

/** A zone a Company may be given (registration and both write paths): on the list, and not west of UTC. */
export function isSupportedCompanyTimeZone(name: string): boolean {
  return isKnownTimeZone(name) && !isWestOfUtc(name);
}

/** The list the zone select is fed with: the list, less the zones west of UTC (ledger review F3). */
export function supportedCompanyTimeZoneList(): readonly string[] {
  return companyTimeZoneList().filter((z) => !isWestOfUtc(z));
}

/**
 * The Company's own zone (`Company.timezone`). After the one-time fix
 * (scripts/b15-fix-company-timezones.ts) and with both write paths validated, a missing or invalid
 * name cannot be stored; this fallback is only a logged guard (R10-R8(a)), so one bad row never
 * throws inside a job.
 */
export function resolveCompanyTimeZone(raw: string | null | undefined): string {
  const name = raw?.trim();
  if (name && isKnownTimeZone(name)) return name;
  logger.warn(
    `Company.timezone ${JSON.stringify(raw ?? null)} is not on the time zone list; using ${DEFAULT_COMPANY_TIMEZONE}`,
  );
  return DEFAULT_COMPANY_TIMEZONE;
}

/**
 * The business date that the instant `at` falls on in `timeZone`, as a date label: UTC midnight of
 * that calendar date (round 10 R10-G3(a), the form every calendar day is stored in). It is NOT
 * local midnight as an instant. At 02:00 on 1 December in Mogadishu (23:00Z on 30 November) it is
 * 1 December 00:00Z.
 */
export function businessDateOf(at: Date, timeZone: string): Date {
  const p = getZonedParts(at, timeZone);
  return new Date(Date.UTC(p.year, p.month - 1, p.day));
}

/** "YYYY-MM-DD" of the business date the instant `at` falls on in `timeZone`. */
export function businessDayKey(at: Date, timeZone: string): string {
  const p = getZonedParts(at, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** A "YYYY-MM-DD" business date as its date label (UTC midnight, R10-G3(a)); null if not a real date. */
export function dateLabelFromKey(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((key ?? "").trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const label = new Date(Date.UTC(y, mo - 1, d));
  if (label.getUTCFullYear() !== y || label.getUTCMonth() !== mo - 1 || label.getUTCDate() !== d) return null;
  return label;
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

/** YYYY-MM for `date` in the Company's zone. */
export function businessCalendarMonthKey(
  date: Date,
  timeZone: string,
): string {
  const { year, month } = getZonedParts(date, timeZone || "UTC");
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** Inclusive UTC range covering one calendar month in `timeZone`. */
export function businessMonthDateRange(
  year: number,
  month: number,
  timeZone: string,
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
  timeZone: string,
): { from: Date; to: Date } {
  const tz = timeZone || "UTC";
  const from = zonedTimeToUtc(year, 1, 1, 0, 0, 0, 0, tz);
  const nextStart = zonedTimeToUtc(year + 1, 1, 1, 0, 0, 0, 0, tz);
  return { from, to: new Date(nextStart.getTime() - 1) };
}

/** Current YYYY-MM in the Company's zone. */
export function currentBusinessMonthKey(
  now: Date,
  timeZone: string,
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
