import { z } from "zod";
import { SmsOutboundStatus } from "@prisma/client";
import {
  capDateRange,
  type Granularity as BucketGranularity,
} from "@/utils/date-buckets";
import {
  businessMonthDateRange,
  businessYearDateRange,
  currentBusinessMonthKey,
  getZonedParts,
  zonedTimeToUtc,
} from "@/utils/business-timezone";
import type { DateRange, ReportScope } from "@/services/report/types";

const isoDate = z
  .string()
  .min(1)
  .refine((s) => !Number.isNaN(Date.parse(s)), "Invalid date");

/** Shared query for dated admin reports (+ optional single-building filter). */
export const reportRangeQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  startDate: isoDate.optional(),
  endDate: isoDate.optional(),
  dateFrom: isoDate.optional(),
  dateTo: isoDate.optional(),
  granularity: z
    .enum(["monthly", "quarterly", "yearly"])
    .optional()
    .default("monthly"),
  buildingId: z.string().min(1).optional(),
  tenantId: z.string().min(1).optional(),
  accountId: z.string().min(1).optional(),
  categoryId: z.string().min(1).optional(),
  period: z
    .enum([
      "today",
      "this_week",
      "this_month",
      "this_year",
      "custom",
      "all_time",
    ])
    .optional(),
  periodMode: z.enum(["all", "month", "year", "custom"]).optional(),
  /** Billing month as YYYY-MM (dashboard-style). */
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "month must be YYYY-MM")
    .optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  status: z
    .enum([
      "PENDING",
      "PARTIALLY_PAID",
      "PAID",
      "OVERDUE",
      "UNPAID",
      "PAID_OR_PARTIAL",
    ])
    .optional(),
});

export type ReportRangeQuery = z.infer<typeof reportRangeQuerySchema>;

/** SMS / communication reports (+ optional status / batch filter). */
export const communicationSmsReportQuerySchema = reportRangeQuerySchema.extend({
  status: z.nativeEnum(SmsOutboundStatus).optional(),
  batchId: z.string().min(1).optional(),
});

export type CommunicationSmsReportQuery = z.infer<
  typeof communicationSmsReportQuerySchema
>;

export const communicationSmsFailedQuerySchema =
  communicationSmsReportQuerySchema.extend({
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(25),
  });

export const communicationReminderEffectivenessQuerySchema =
  reportRangeQuerySchema.extend({
    windowDays: z.coerce.number().int().min(1).max(90).optional().default(7),
  });

export const dashboardFinancialsQuerySchema = z.object({
  buildingId: z.string().min(1).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  startDate: isoDate.optional(),
  endDate: isoDate.optional(),
  dateFrom: isoDate.optional(),
  dateTo: isoDate.optional(),
  periodMode: z.enum(["all", "month", "year", "custom"]).optional(),
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "month must be YYYY-MM")
    .optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export type DashboardFinancialsQuery = z.infer<
  typeof dashboardFinancialsQuerySchema
>;

/** Global reports: same date rules, no building filter. */
export const globalReportRangeQuerySchema = reportRangeQuerySchema.omit({
  buildingId: true,
});

export type GlobalReportRangeQuery = z.infer<
  typeof globalReportRangeQuerySchema
>;

const MAX_RANGE_MONTHS = 60;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Date-only query params (YYYY-MM-DD) span whole UTC days; ISO datetimes are preserved. */
function parseReportRangeStart(raw: string): Date {
  const trimmed = raw.trim();
  if (DATE_ONLY.test(trimmed)) {
    const [y, m, d] = trimmed.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
  }
  return new Date(trimmed);
}

function parseReportRangeEnd(raw: string): Date {
  const trimmed = raw.trim();
  if (DATE_ONLY.test(trimmed)) {
    const [y, m, d] = trimmed.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999));
  }
  return new Date(trimmed);
}

/**
 * Resolve ISO date range from query aliases; cap span to MAX_RANGE_MONTHS.
 * When both ends omitted, uses last `defaultMonthsBack` full months ending now.
 */
export function resolveReportDateRange(
  parsed: Pick<
    ReportRangeQuery,
    "from" | "to" | "startDate" | "endDate" | "dateFrom" | "dateTo" | "period"
  >,
  defaultMonthsBack: number,
  timeZone: string,
): DateRange {
  if (parsed.period === "all_time") {
    return { from: new Date(0), to: new Date() };
  }

  if (parsed.period && parsed.period !== "custom") {
    return capDateRange(...periodToRange(parsed.period, timeZone), MAX_RANGE_MONTHS);
  }

  const toRaw = parsed.to ?? parsed.endDate ?? parsed.dateTo;
  const fromRaw = parsed.from ?? parsed.startDate ?? parsed.dateFrom;
  const to = toRaw ? parseReportRangeEnd(toRaw) : new Date();
  let from: Date;
  if (fromRaw) {
    from = parseReportRangeStart(fromRaw);
  } else {
    from = new Date(
      Date.UTC(
        to.getUTCFullYear(),
        to.getUTCMonth() - defaultMonthsBack,
        1,
        0,
        0,
        0,
        0,
      ),
    );
  }
  return capDateRange(from, to, MAX_RANGE_MONTHS);
}

/** Resolve date range for rent collection (dashboard-style period modes). */
export function resolveRentCollectionDateRange(
  parsed: Pick<
    ReportRangeQuery,
    | "from"
    | "to"
    | "startDate"
    | "endDate"
    | "dateFrom"
    | "dateTo"
    | "period"
    | "periodMode"
    | "month"
    | "year"
  >,
  timeZone: string,
): { range: DateRange; allTime: boolean } {
  const mode =
    parsed.periodMode ??
    (parsed.period === "all_time"
      ? "all"
      : parsed.period === "this_month"
        ? "month"
        : parsed.period === "this_year"
          ? "year"
          : parsed.period === "custom"
            ? "custom"
            : undefined);

  if (mode === "all" || parsed.period === "all_time") {
    return { range: { from: new Date(0), to: new Date() }, allTime: true };
  }

  if (mode === "month") {
    const monthStr = parsed.month ?? currentBusinessMonthKey(new Date(), timeZone);
    const [y, m] = monthStr.split("-").map(Number);
    const range = businessMonthDateRange(y, m || 1, timeZone);
    return { range, allTime: false };
  }

  if (mode === "year") {
    const y =
      parsed.year ?? getZonedParts(new Date(), timeZone).year;
    return { range: businessYearDateRange(y, timeZone), allTime: false };
  }

  if (mode === "custom") {
    return {
      range: resolveReportDateRange({ ...parsed, period: "custom" }, 5, timeZone),
      allTime: false,
    };
  }

  return {
    range: resolveReportDateRange(parsed, 5, timeZone),
    allTime: false,
  };
}

function periodToRange(period: NonNullable<ReportRangeQuery["period"]>, tz: string): [Date, Date] {
  const now = new Date();
  const zoned = getZonedParts(now, tz);
  const todayStart = zonedTimeToUtc(
    zoned.year,
    zoned.month,
    zoned.day,
    0,
    0,
    0,
    0,
    tz,
  );
  // Next calendar day noon-ish probe → start of that day − 1ms (avoids 23:59:59.999 drift).
  const tp = getZonedParts(new Date(todayStart.getTime() + 36 * 60 * 60 * 1000), tz);
  const nextDayStart = zonedTimeToUtc(tp.year, tp.month, tp.day, 0, 0, 0, 0, tz);
  const cappedEnd = new Date(nextDayStart.getTime() - 1);

  if (period === "today") {
    return [todayStart, cappedEnd];
  }
  if (period === "this_week") {
    const utcNoon = zonedTimeToUtc(
      zoned.year,
      zoned.month,
      zoned.day,
      12,
      0,
      0,
      0,
      tz,
    );
    const day = utcNoon.getUTCDay();
    const mondayOffset = day === 0 ? -6 : 1 - day;
    const monday = new Date(utcNoon);
    monday.setUTCDate(monday.getUTCDate() + mondayOffset);
    const mp = getZonedParts(monday, tz);
    const start = zonedTimeToUtc(mp.year, mp.month, mp.day, 0, 0, 0, 0, tz);
    return [start, cappedEnd];
  }
  if (period === "this_month") {
    const { from } = businessMonthDateRange(zoned.year, zoned.month, tz);
    return [from, cappedEnd];
  }
  const { from } = businessYearDateRange(zoned.year, tz);
  return [from, cappedEnd];
}

export function adminScopeFromQuery(
  companyId: string,
  buildingId?: string,
): ReportScope {
  return {
    companyId,
    ...(buildingId ? { buildingIds: [buildingId] } : {}),
  };
}

export function granularityFromQuery(
  g: ReportRangeQuery["granularity"],
): BucketGranularity {
  return g ?? "monthly";
}

/** Stock valuation: as of a date (default now), for Supplies, Shop Products or both. */
export const stockValuationQuerySchema = z.object({
  asOf: isoDate.optional(),
  kind: z.enum(["SUPPLY", "SHOP_PRODUCT", "ALL"]).optional().default("SUPPLY"),
});

/**
 * "As of 2026-09-30" means the end of that day in the Company's zone; a
 * full timestamp is used as is; nothing means now.
 */
export function resolveAsOfDate(value: string | undefined, timeZone: string, now = new Date()): Date {
  if (!value) return now;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return new Date(value);
  return zonedTimeToUtc(Number(m[1]), Number(m[2]), Number(m[3]), 23, 59, 59, 999, timeZone);
}
