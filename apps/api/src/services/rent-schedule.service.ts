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
import { leaseRentForPeriod } from "@/utils/lease-rent";
import { getOrCreateCompanySettings } from "@/utils/company-settings";
import { billingMonthBounds } from "@/services/financial/billing-period-match";
import { loadRentCoverageInvoices } from "@/services/financial/invoice.service";
import {
  findInvoiceForScheduleMonth,
  invoiceRentPeriods,
  rentPaidForPeriod,
} from "@/services/financial/rent-periods";
import { calendarMonthKey } from "@/services/report/billing-month-attribution";
import {
  allocatePaymentsChronologically,
  invoiceChargeAmounts,
} from "@/services/financial/charges";

export type DbClient = Prisma.TransactionClient | typeof prisma;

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
    const periodAmount = leaseRentForPeriod(lease, bounds.periodStart).rent;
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
  const rows = buildScheduleRowsForLease(lease, resolved);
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
  // Candidates: rent invoices whose span reaches the schedule's month.
  const candidates = await db.invoice.findMany({
    where: {
      leaseId: schedule.leaseId,
      isDeleted: false,
      status: { not: "CANCELLED" },
      AND: [notTrue("isUtilityOnly", "Invoice")],
      periodStartDate: { lte: addDays(month.lte, 1) },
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
  const covering = findInvoiceForScheduleMonth(candidates, schedule.periodStartDate, await companyTimeZone(db, schedule.companyId));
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
  }
  // On a lease with a discount the Invoice says what the period was charged: the discount may have changed since.
  let expectedAmount = schedule.expectedAmount;
  const charged = covering?.period.amount ?? 0;
  if (charged > 0 && charged !== expectedAmount) {
    const lease = await db.lease.findFirst({ where: { id: schedule.leaseId }, select: { discountAmount: true } });
    if ((lease?.discountAmount ?? 0) > 0) expectedAmount = charged;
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
export async function withCoveringInvoices<T extends { periodStartDate: Date }>(
  companyId: string,
  leaseId: string,
  rows: T[],
) {
  const invoices = await prisma.invoice.findMany({
    where: {
      leaseId,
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
  const byMonth = new Map<string, (typeof invoices)[number]>();
  for (const inv of invoices) {
    for (const p of invoiceRentPeriods(inv)) {
      const key = calendarMonthKey(p.periodStart, tz);
      if (!byMonth.has(key)) byMonth.set(key, inv);
    }
  }
  return rows.map((r) => {
    const inv = byMonth.get(calendarMonthKey(r.periodStartDate, tz));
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

  if (scope === "all") {
    await db.rentSchedule.updateMany({
      where: { leaseId, isDeleted: false },
      data: { isDeleted: true },
    });
    return;
  }

  const schedules = await db.rentSchedule.findMany({
    where: { leaseId, isDeleted: false },
    select: { id: true, dueDate: true, paidAmount: true },
  });

  for (const s of schedules) {
    // Periods already (partly) paid through their Invoice keep their history.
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
 * Keep unpaid schedule expectedAmount in sync with the live lease rent.
 * Skips periods already paid through their Invoice so paid history stays intact. Where a lease discount is or was in
 * play (`discountChanged`), a period already on an Invoice is skipped too: its Invoice never changes.
 * Batches payment lookup + status-grouped updateMany to stay inside short txs.
 */
export async function syncUnpaidScheduleAmountsFromLease(
  leaseId: string,
  companyId: string,
  db: DbClient = prisma,
  discountChanged = false,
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

    const schedules = await db.rentSchedule.findMany({
    where: {
      leaseId,
      companyId,
      isDeleted: false,
      status: {
        in: [
          RentScheduleStatus.PENDING,
          RentScheduleStatus.PARTIALLY_PAID,
          RentScheduleStatus.OVERDUE,
        ],
      },
    },
    select: { id: true, periodStartDate: true, expectedAmount: true, paidAmount: true, dueDate: true },
  });

  if (schedules.length === 0) return 0;

  const keepInvoiced = discountChanged || (lease.discountAmount ?? 0) > 0;
  const invoices = keepInvoiced ? await loadRentCoverageInvoices({ companyId, leaseId, db }) : [];
  const timeZone = keepInvoiced ? await companyTimeZone(db, companyId) : "";

  const groups = new Map<string, { status: RentScheduleStatus; expectedAmount: number; ids: string[] }>();
  for (const s of schedules) {
    // Periods already (partly) paid through their Invoice keep their amount.
    if (s.paidAmount > 0) continue;
    const periodAmount = leaseRentForPeriod(lease, s.periodStartDate).rent;
    if (s.expectedAmount === periodAmount) continue;
    if (keepInvoiced && findInvoiceForScheduleMonth(invoices, s.periodStartDate, timeZone)) continue;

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
