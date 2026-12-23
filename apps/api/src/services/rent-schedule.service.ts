import type { Lease, Prisma } from "@prisma/client";
import { notTrue, nullOrUnset } from "@/utils/mongo-filters";
import {
  LeaseStatus,
  PaymentFrequency,
  RentScheduleStatus,
} from "@prisma/client";
import { addDays, addMonths, addYears, startOfDay, isBefore, max, min } from "date-fns";
import prisma from "@/lib/prisma";
import { companyTimeZone } from "@/areas/platform/company-time-zone";
import {
  BILLING_PERIOD_STANDARD,
  type BillingPeriodStandardValue,
  calendarPeriodContaining,
  calendarPeriodContainingMonths,
  leaseAnchoredPeriod,
  nextCalendarPeriodStart,
  nextCalendarPeriodStartMonths,
  nextLeaseAnchoredPeriodStart,
  resolveBillingPeriodMonths,
} from "@/utils/lease-period";
import { leaseRentForPeriod, type DiscountHistory } from "@/utils/lease-rent";
import { leaseDiscountHistory } from "@/services/financial/lease-discount-history";
import { getOrCreateCompanySettings } from "@/utils/company-settings";
import { billingMonthBounds } from "@/services/financial/billing-period-match";
import { invoicesOfLeaseOrParty, leaseRentParty, loadRentCoverageInvoices } from "@/services/financial/invoice.service";
import {
  findInvoiceForScheduleMonth,
  invoiceRentPeriods,
  rentPaidForPeriod,
  rentPeriodsClash,
  type RentCoverageInvoice,
} from "@/services/financial/rent-periods";
import { calendarMonthKey } from "@/services/report/billing-month-attribution";
import { businessDayKey } from "@/utils/business-timezone";
import {
  allocatePaymentsChronologically,
  invoiceChargeAmounts,
} from "@/services/financial/charges";

export type DbClient = Prisma.TransactionClient | typeof prisma;

/**
 * How a lease's schedule periods are told apart, in the Company's zone: a period of a month or longer by the calendar
 * month it starts in (as its Invoice finds it, findInvoiceForScheduleMonth); a shorter one (a week) by the day it starts.
 */
export function schedulePeriodKey(
  lease: Pick<Lease, "paymentFrequency" | "billingPeriodMonths">,
  timeZone: string,
): (periodStart: Date) => string {
  const months = resolveBillingPeriodMonths(lease.billingPeriodMonths, lease.paymentFrequency);
  return months != null && months >= 1 ? (d) => calendarMonthKey(d, timeZone) : (d) => businessDayKey(d, timeZone);
}

type SchedulePeriod = { periodStartDate: Date; periodEndDate: Date };
type PeriodLength = Pick<Lease, "paymentFrequency" | "billingPeriodMonths">;

/** A lease billed by the week: its frequency says so and it names no months. */
const billedByWeek = (lease: PeriodLength) => !(Number(resolveBillingPeriodMonths(lease.billingPeriodMonths, lease.paymentFrequency)) >= 1);

const DAY_MS = 86_400_000;
const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / DAY_MS);

/**
 * The Invoice covering a schedule period, and its rent line. By the period's key; a week that no line starts with is
 * covered by a line over any of its days (one made by hand from mid-week, or for a whole month).
 */
function invoiceOfSchedule<T extends RentCoverageInvoice>(invoices: T[], schedule: SchedulePeriod, lease: PeriodLength, timeZone: string) {
  const own = findInvoiceForScheduleMonth(invoices, schedule.periodStartDate, timeZone, schedulePeriodKey(lease, timeZone));
  if (own || !billedByWeek(lease)) return own;
  const week = { periodStart: schedule.periodStartDate, periodEnd: schedule.periodEndDate };
  for (const invoice of invoices) {
    const periods = invoiceRentPeriods(invoice);
    const index = periods.findIndex((p) => rentPeriodsClash(p, week));
    if (index >= 0) return { invoice, period: periods[index], index, periods };
  }
  return null;
}

/** Due date is period start; optional billingDay overrides day-of-month on that month. */
function applyBillingDay(periodStart: Date, billingDay: number | null | undefined): Date {
  if (!billingDay || billingDay < 1 || billingDay > 28) {
    return periodStart;
  }
  const y = periodStart.getFullYear();
  const m = periodStart.getMonth();
  const d = Math.min(billingDay, 28);
  return new Date(y, m, d, 0, 0, 0, 0);
}

function computeInitialScheduleStatus(
  dueDate: Date,
  paidAmount: number,
  expectedAmount: number,
): RentScheduleStatus {
  const now = startOfDay(new Date());
  const due = startOfDay(dueDate);
  if (paidAmount >= expectedAmount) return RentScheduleStatus.PAID;
  if (paidAmount > 0) return RentScheduleStatus.PARTIALLY_PAID;
  if (isBefore(due, now)) return RentScheduleStatus.OVERDUE;
  return RentScheduleStatus.PENDING;
}

type ScheduleLease = Pick<
  Lease,
  | "startDate"
  | "endDate"
  | "rentAmount"
  | "paymentFrequency"
  | "billingDay"
  | "billingPeriodMonths"
> &
  Partial<Pick<Lease, "numberOfMonths" | "leasePeriodMonths" | "discountType" | "discountAmount">>;

/** Build rent period rows for a lease (no DB writes). */
export function buildScheduleRowsForLease(
  lease: ScheduleLease,
  standard: BillingPeriodStandardValue | string = BILLING_PERIOD_STANDARD.LEASE_MONTHS,
  history: DiscountHistory = [],
): Array<{
  periodStartDate: Date;
  periodEndDate: Date;
  dueDate: Date;
  expectedAmount: number;
  status: RentScheduleStatus;
  paidAmount: number;
}> {
  const months = resolveBillingPeriodMonths(
    lease.billingPeriodMonths,
    lease.paymentFrequency,
  );

  // Legacy weekly without months: calendar weeks
  const isWeekly =
    lease.paymentFrequency === PaymentFrequency.WEEKLY && months == null;

  if (!isWeekly && (months == null || months < 1)) {
    return [];
  }

  const rows: Array<{
    periodStartDate: Date;
    periodEndDate: Date;
    dueDate: Date;
    expectedAmount: number;
    status: RentScheduleStatus;
    paidAmount: number;
  }> = [];

  const leaseStart = startOfDay(lease.startDate);
  const hardEnd = lease.endDate
    ? startOfDay(lease.endDate)
    : min([addMonths(leaseStart, 24), addYears(leaseStart, 2)]);

  const useLeaseMonths =
    !isWeekly && standard === BILLING_PERIOD_STANDARD.LEASE_MONTHS;

  let periodStart: Date;
  if (isWeekly) {
    const first = calendarPeriodContaining(leaseStart, PaymentFrequency.WEEKLY);
    if (!first) return [];
    periodStart = first.periodStart;
  } else if (useLeaseMonths) {
    periodStart = leaseStart;
  } else {
    const first = calendarPeriodContainingMonths(leaseStart, months!);
    if (!first) return [];
    periodStart = first.periodStart;
  }

  let guard = 0;
  const maxPeriods = 500;

  while (guard < maxPeriods && periodStart.getTime() <= hardEnd.getTime()) {
    let bounds: { periodStart: Date; periodEnd: Date };
    if (isWeekly) {
      const b = calendarPeriodContaining(periodStart, PaymentFrequency.WEEKLY);
      if (!b) break;
      bounds = b;
    } else if (useLeaseMonths) {
      bounds = leaseAnchoredPeriod(periodStart, months!);
    } else {
      const b = calendarPeriodContainingMonths(periodStart, months!);
      if (!b) break;
      bounds = b;
    }

    let periodEnd = bounds.periodEnd;
    if (periodEnd.getTime() > hardEnd.getTime()) {
      periodEnd = new Date(hardEnd);
    }

    const rawDue = useLeaseMonths
      ? bounds.periodStart
      : applyBillingDay(bounds.periodStart, lease.billingDay ?? undefined);
    const dueDate = max([rawDue, leaseStart]);
    const periodAmount = leaseRentForPeriod(lease, bounds.periodStart, undefined, history).rent;
    const status = computeInitialScheduleStatus(dueDate, 0, periodAmount);

    rows.push({
      periodStartDate: new Date(bounds.periodStart),
      periodEndDate: new Date(periodEnd),
      dueDate: new Date(dueDate),
      expectedAmount: periodAmount,
      status,
      paidAmount: 0,
    });

    let next: Date | null;
    if (isWeekly) {
      next = nextCalendarPeriodStart(bounds.periodStart, PaymentFrequency.WEEKLY);
    } else if (useLeaseMonths) {
      next = nextLeaseAnchoredPeriodStart(bounds.periodStart, months!);
    } else {
      next = nextCalendarPeriodStartMonths(bounds.periodStart, months!);
    }
    if (!next) break;
    periodStart = next;
    guard++;
  }

  return rows;
}

async function resolveCompanyBillingStandard(
  companyId: string,
  db: DbClient = prisma,
): Promise<BillingPeriodStandardValue | string> {
  if (db === prisma) {
    const settings = await getOrCreateCompanySettings(companyId);
    return (
      settings.billingPeriodStandard ?? BILLING_PERIOD_STANDARD.LEASE_MONTHS
    );
  }
  const settings = await db.companySettings.findUnique({
    where: { companyId },
    select: { billingPeriodStandard: true },
  });
  return (
    settings?.billingPeriodStandard ?? BILLING_PERIOD_STANDARD.LEASE_MONTHS
  );
}

export async function insertGeneratedSchedules(
  db: DbClient,
  leaseId: string,
  companyId: string,
  lease: ScheduleLease,
  standard?: BillingPeriodStandardValue | string,
): Promise<number> {
  const resolved =
    standard ?? (await resolveCompanyBillingStandard(companyId, db));
  const history = await leaseDiscountHistory({ id: leaseId, companyId, ...lease }, db);
  // A period that still has its schedule (paid, or on an Invoice, kept by a regenerate) is not made twice. A period is
  // known by `schedulePeriodKey`: a kept monthly one whose days differ from the new one's (a start date moved since)
  // still holds its month; a kept week holds only its own week.
  const kept = await db.rentSchedule.findMany({ where: { leaseId, isDeleted: false }, select: { periodStartDate: true } });
  const keyOf = schedulePeriodKey(lease, await companyTimeZone(db, companyId));
  const keptPeriods = new Set(kept.map((s) => keyOf(s.periodStartDate)));
  const rows = buildScheduleRowsForLease(lease, resolved, history).filter((r) => !keptPeriods.has(keyOf(r.periodStartDate)));
  if (rows.length === 0) return 0;

  await db.rentSchedule.createMany({
    data: rows.map((r) => ({
      leaseId,
      companyId,
      periodStartDate: r.periodStartDate,
      periodEndDate: r.periodEndDate,
      dueDate: r.dueDate,
      expectedAmount: r.expectedAmount,
      paidAmount: r.paidAmount,
      status: r.status,
    })),
  });
  return rows.length;
}

/**
 * Rent Schedules are view-only (ADR 0001): a period's paid amount and status
 * mirror the Invoice covering it; payments are never recorded against a schedule.
 * An Invoice may cover several rent periods (back rent + current); its collected
 * rent settles them oldest first.
 */
export async function recomputeScheduleStatus(
  scheduleId: string,
  db: DbClient = prisma,
): Promise<void> {
  const schedule = await db.rentSchedule.findFirst({
    where: { id: scheduleId, isDeleted: false },
  });
  if (!schedule) return;

  const month = billingMonthBounds(schedule.periodStartDate);
  // Candidates: rent invoices whose span reaches the schedule's month. The lease's own, and its primary tenant's on its
  // Unit that name no Lease, as the invoicing runs count them.
  const party = await leaseRentParty(db, { id: schedule.leaseId, companyId: schedule.companyId });
  const candidates = await db.invoice.findMany({
    where: {
      companyId: schedule.companyId,
      ...invoicesOfLeaseOrParty({ leaseId: schedule.leaseId, ...party, orUnlinked: true }),
      isDeleted: false,
      status: { not: "CANCELLED" },
      AND: [notTrue("isUtilityOnly", "Invoice")],
      periodStartDate: { lte: max([addDays(month.lte, 1), schedule.periodEndDate]) },
      periodEndDate: { gte: addDays(month.gte, -1) },
    },
    orderBy: { createdAt: "desc" },
    include: {
      payments: {
        where: { isDeleted: false, status: { not: "REFUNDED" } },
        orderBy: [{ paidAt: "asc" }, { id: "asc" }],
      },
    },
  });
  const lease = await db.lease.findFirst({
    where: { id: schedule.leaseId, companyId: schedule.companyId },
    select: { discountAmount: true, paymentFrequency: true, billingPeriodMonths: true },
  });
  if (!lease) return;
  const covering = invoiceOfSchedule(candidates, schedule, lease, await companyTimeZone(db, schedule.companyId));
  // A line over several weeks pays them oldest first: the weeks of it before this one.
  const byWeek = !!covering && billedByWeek(lease);
  const weeksBefore = byWeek ? Math.max(0, Math.ceil(daysBetween(covering.period.periodStart, schedule.periodStartDate) / 7)) : 0;
  const severalWeeks = byWeek && daysBetween(covering.period.periodStart, covering.period.periodEnd) > 7;
  const invoice = covering?.invoice ?? null;

  let rentPaid = 0;
  if (covering && invoice) {
    const splits = allocatePaymentsChronologically(
      invoiceChargeAmounts(invoice),
      invoice.payments,
    );
    let invoiceRentPaid = 0;
    for (const split of splits.values()) invoiceRentPaid += split.RENT;
    rentPaid = rentPaidForPeriod(covering.periods, covering.index, invoiceRentPaid);
    if (weeksBefore > 0) rentPaid = Math.max(0, Math.round((rentPaid - weeksBefore * schedule.expectedAmount) * 100) / 100);
  }
  // Where a lease discount is or was in play, the Invoice says what the period was charged: the schedule follows it.
  let expectedAmount = schedule.expectedAmount;
  const charged = covering?.period.amount ?? 0;
  if (invoice && charged > 0 && charged !== expectedAmount && !severalWeeks) {
    const billedUnderDiscount = !!covering?.period.discountType && covering.period.discountType !== "NONE";
    if ((lease.discountAmount ?? 0) > 0 || billedUnderDiscount) expectedAmount = charged;
  }
  const paidAmount = Math.min(rentPaid, expectedAmount);
  const status = computeInitialScheduleStatus(
    covering?.period.dueDate ?? invoice?.dueDate ?? schedule.dueDate,
    paidAmount,
    expectedAmount,
  );

  if (paidAmount === schedule.paidAmount && status === schedule.status && expectedAmount === schedule.expectedAmount) return;
  await db.rentSchedule.update({
    where: { id: scheduleId },
    data: { paidAmount, status, ...(expectedAmount === schedule.expectedAmount ? {} : { expectedAmount }) },
  });
}

/** Re-derive every schedule period on a lease from its Invoices. */
export async function syncSchedulesFromInvoices(
  leaseId: string,
  db: DbClient = prisma,
): Promise<void> {
  const schedules = await db.rentSchedule.findMany({
    where: { leaseId, isDeleted: false },
    select: { id: true },
  });
  for (const s of schedules) {
    await recomputeScheduleStatus(s.id, db);
  }
}

/**
 * Each schedule period with the rent Invoice covering it, or `invoice: null`
 * ("not yet invoiced").
 */
export async function withCoveringInvoices<T extends SchedulePeriod>(
  companyId: string,
  leaseId: string,
  rows: T[],
) {
  const party = await leaseRentParty(prisma, { id: leaseId, companyId });
  const invoices = await prisma.invoice.findMany({
    where: {
      ...invoicesOfLeaseOrParty({ leaseId, ...party, orUnlinked: true }),
      companyId,
      isDeleted: false,
      status: { not: "CANCELLED" },
      AND: [notTrue("isUtilityOnly", "Invoice")],
    },
    select: {
      id: true,
      invoiceNumber: true,
      status: true,
      balance: true,
      periodStartDate: true,
      periodEndDate: true,
      rentAmount: true,
      rentPeriods: true,
      isUtilityOnly: true,
    },
    orderBy: { createdAt: "desc" },
  });
  // Every rent period an invoice carries (back rent + current) counts as invoiced.
  const tz = await companyTimeZone(prisma, companyId);
  const lease = await prisma.lease.findFirst({ where: { id: leaseId, companyId }, select: { paymentFrequency: true, billingPeriodMonths: true } });
  const keyOf = lease ? schedulePeriodKey(lease, tz) : (d: Date) => calendarMonthKey(d, tz);
  const byKey = new Map<string, (typeof invoices)[number]>();
  for (const inv of invoices) {
    for (const p of invoiceRentPeriods(inv)) {
      const key = keyOf(p.periodStart);
      if (!byKey.has(key)) byKey.set(key, inv);
    }
  }
  return rows.map((r) => {
    const inv = byKey.get(keyOf(r.periodStartDate)) ?? (lease && billedByWeek(lease) ? invoiceOfSchedule(invoices, r, lease, tz)?.invoice : undefined);
    return {
      ...r,
      invoice: inv
        ? { id: inv.id, invoiceNumber: inv.invoiceNumber, status: inv.status, balance: inv.balance }
        : null,
    };
  });
}

/** @deprecated Use getOutstandingForLease from @/services/report/outstanding.service */
export { getOutstandingForLease } from "@/services/report/outstanding.service";

export async function softDeleteSchedulesForRegenerate(
  db: DbClient,
  leaseId: string,
  scope: "unpaid" | "future" | "all",
): Promise<void> {
  const today = startOfDay(new Date());

  const schedules = await db.rentSchedule.findMany({
    where: { leaseId, isDeleted: false },
    select: { id: true, companyId: true, periodStartDate: true, periodEndDate: true, dueDate: true, paidAmount: true },
  });
  if (schedules.length === 0) return;
  // A period on an Invoice keeps its schedule, whatever the scope: it follows its Invoice. So does a period paid in
  // whole or in part: its payment and the amount it was paid against stay as they are. Only a period neither billed nor
  // paid is made again, from the lease as it is now.
  const companyId = schedules[0].companyId;
  const party = await leaseRentParty(db, { id: leaseId, companyId });
  const invoices = await loadRentCoverageInvoices({ companyId, leaseId, ...party, orUnlinked: true, db });
  const lease = await db.lease.findFirst({ where: { id: leaseId, companyId }, select: { paymentFrequency: true, billingPeriodMonths: true } });
  const timeZone = await companyTimeZone(db, companyId);

  for (const s of schedules) {
    if (lease ? invoiceOfSchedule(invoices, s, lease, timeZone) : findInvoiceForScheduleMonth(invoices, s.periodStartDate, timeZone)) continue;
    if (s.paidAmount > 0) continue;
    if (scope === "future" && isBefore(startOfDay(s.dueDate), today)) continue;
    await db.rentSchedule.update({
      where: { id: s.id },
      data: { isDeleted: true },
    });
  }
}

export async function regenerateSchedulesForLease(
  leaseId: string,
  companyId: string,
  scope: "unpaid" | "future" | "all",
): Promise<{ inserted: number }> {
  const lease = await prisma.lease.findFirst({
    where: { id: leaseId, companyId, isDeleted: false },
  });
  if (!lease) throw new Error("Lease not found");
  if (lease.status !== LeaseStatus.ACTIVE) {
    throw new Error("Schedules can only be regenerated for ACTIVE leases");
  }

  const months = resolveBillingPeriodMonths(
    lease.billingPeriodMonths,
    lease.paymentFrequency,
  );
  const isWeekly =
    lease.paymentFrequency === PaymentFrequency.WEEKLY && months == null;
  if (!isWeekly && (months == null || months < 1)) {
    throw new Error(
      "Cannot auto-regenerate schedules without billingPeriodMonths or a known frequency",
    );
  }

  const standard = await resolveCompanyBillingStandard(companyId);

  return prisma.$transaction(async (tx) => {
    await softDeleteSchedulesForRegenerate(tx, leaseId, scope);
    const inserted = await insertGeneratedSchedules(
      tx,
      leaseId,
      companyId,
      lease,
      standard,
    );
    return { inserted };
  });
}

/**
 * Keep the schedules of periods not yet invoiced in step with the live lease rent, whatever their status (a period a
 * whole discount made 0 and PAID is owed again when the discount goes). A period on an Invoice is never rewritten
 * here: it follows its Invoice. Status-grouped updateMany keeps the transaction short.
 */
/**
 * The schedules of the rent lines an Invoice is about to bill, written in the Invoice's own transaction: each one of
 * the current period takes the rent charged (its status from what is paid). A schedule of back rent is only written,
 * not changed. Writing them makes a lease edit syncing the same schedules wait for this Invoice, or this wait for it.
 */
export async function scheduleFollowsInvoice(
  db: DbClient,
  leaseId: string,
  lines: ReadonlyArray<{ periodStart: Date; periodEnd: Date; amount: number; kind: string }>,
): Promise<void> {
  for (const line of lines) {
    const where = { leaseId, isDeleted: false, periodStartDate: { gte: addDays(line.periodStart, -1), lte: line.periodEnd } };
    if (line.kind !== "CURRENT") {
      await db.rentSchedule.updateMany({ where, data: { updatedAt: new Date() } });
      continue;
    }
    for (const s of await db.rentSchedule.findMany({ where, select: { id: true, dueDate: true, paidAmount: true } })) {
      const expectedAmount = line.amount;
      await db.rentSchedule.update({
        where: { id: s.id },
        data: { expectedAmount, status: computeInitialScheduleStatus(s.dueDate, Math.min(s.paidAmount, expectedAmount), expectedAmount) },
      });
    }
  }
}

export async function syncUnpaidScheduleAmountsFromLease(
  leaseId: string,
  companyId: string,
  db: DbClient = prisma,
): Promise<number> {
  const lease = await db.lease.findFirst({
    where: { id: leaseId, companyId, isDeleted: false },
    select: {
      rentAmount: true,
      billingPeriodMonths: true,
      paymentFrequency: true,
      startDate: true,
      endDate: true,
      numberOfMonths: true,
      leasePeriodMonths: true,
      discountType: true,
      discountAmount: true,
    },
  });
  if (!lease) return 0;

  // The lease's schedules are written first, before its Invoices are read: a run invoicing one of them at the same
  // time writes that schedule too (`scheduleFollowsInvoice`), so one of the two waits for the other, and an Invoice
  // made meanwhile is seen here or puts its schedule right itself.
  const touched = await db.rentSchedule.updateMany({ where: { leaseId, companyId, isDeleted: false }, data: { updatedAt: new Date() } });
  if (touched.count === 0) return 0;

  const schedules = await db.rentSchedule.findMany({
    where: { leaseId, companyId, isDeleted: false },
    select: { id: true, periodStartDate: true, periodEndDate: true, expectedAmount: true, paidAmount: true, dueDate: true, status: true },
  });

  const party = await leaseRentParty(db, { id: leaseId, companyId });
  const invoices = await loadRentCoverageInvoices({ companyId, leaseId, ...party, orUnlinked: true, db });
  const timeZone = await companyTimeZone(db, companyId);
  const history = await leaseDiscountHistory({ id: leaseId, companyId, ...lease }, db);

  const groups = new Map<string, { status: RentScheduleStatus; expectedAmount: number; ids: string[] }>();
  for (const s of schedules) {
    if (invoiceOfSchedule(invoices, s, lease, timeZone)) continue;
    const periodAmount = leaseRentForPeriod(lease, s.periodStartDate, undefined, history).rent;
    if (s.expectedAmount === periodAmount) continue;
    const status = computeInitialScheduleStatus(
      s.dueDate,
      s.paidAmount,
      periodAmount,
    );
    const key = `${status} ${periodAmount}`;
    const group = groups.get(key);
    if (group) group.ids.push(s.id);
    else groups.set(key, { status, expectedAmount: periodAmount, ids: [s.id] });
  }

  let updated = 0;
  for (const { status, expectedAmount, ids } of groups.values()) {
    const result = await db.rentSchedule.updateMany({
      where: { id: { in: ids } },
      data: { expectedAmount, status },
    });
    updated += result.count;
  }
  return updated;
}

export { resolveBillingPeriodMonths };
