import { syncInvoiceBooksNow } from "@/services/financial/rent-postings.service";
import { InvoiceStatus, LeaseStatus } from '@prisma/client';
import { attachPendingUtilityCharges } from '@/services/utility/utility-charge.service';
import type { UtilitiesPeriodMode } from '@/services/utility/utility-charge-rules';
import prisma from '@/lib/prisma';
import { unitBuildingId } from '@/utils/unit-place';
import {
  generateInvoiceNumber,
  computeInvoiceStatus,
} from '@/services/financial/account-ledger.service';
import { withCashAndBankTransaction } from '@/services/financial/cash-and-bank-posting.service';
import {
  findExistingInvoiceForPeriod,
  INVOICE_RUN_ATTEMPTS,
  invoicesOfLeaseOrParty,
  isRentPeriodTaken,
  leaseRentParty,
} from '@/services/financial/invoice.service';
import {
  BILLING_PERIOD_STANDARD,
  billingPeriodContaining,
  resolveBillingPeriodMonths,
} from '@/utils/lease-period';
import { billedRentPeriods, invoiceUtilitiesOfRentFreePeriod, leaseRentNow, rentDiscountNoteNow } from '@/services/financial/lease-discount-history';
import { scheduleFollowsInvoice } from '@/services/rent-schedule.service';
import { invoiceRentPeriods, rentPeriodsClash } from '@/services/financial/rent-periods';
import { toCents } from '@/services/books/journal-rules';
import { POSTING_FAILURE_OPERATION, raisePostingFailureOnce } from '@/services/books/posting-failure.service';
import logger from '@/utils/logger';
import { getOrCreateCompanySettings } from '@/utils/company-settings';
import { invoiceDueDate } from '@/services/financial/invoice-dates';
import { notTrue, nullOrUnset } from '@/utils/mongo-filters';
import { isLiveLease } from '@/services/financial/live-lease';
import {
  businessDateOf,
  resolveCompanyTimeZone,
} from '@/utils/business-timezone';

// Re-export timezone helpers used by jobs / controllers.
export {
  getZonedParts,
  endOfCurrentMonthInTimezone,
  isSameLocalMonth,
} from '@/utils/business-timezone';

export type AutoGenerateInvoicesResult = {
  createdCount: number;
  invoiceNumbers: string[];
};

/**
 * Create invoices for active leases for the current billing period when none
 * exists. Rent comes from the live lease, after its discount (leaseRentForPeriod).
 * Waiting Utility Charges are added for the previous month by default
 * (`utilitiesPeriod: "SAME_AS_RENT"` also adds the rent period's charges).
 * `buildingIds` (a manager's request) keeps to the leases of those Buildings; without it, the whole Company.
 */
export async function autoGenerateInvoicesForCompany(
  companyId: string,
  opts: { utilitiesPeriod?: UtilitiesPeriodMode; buildingIds?: string[] } = {},
): Promise<AutoGenerateInvoicesResult> {
  const utilitiesPeriod = opts.utilitiesPeriod ?? 'PREVIOUS_MONTH';
  const company = await prisma.company.findFirst({
    where: { id: companyId, isDeleted: false },
    select: { timezone: true },
  });
  const timeZone = resolveCompanyTimeZone(company?.timezone);
  const now = new Date();
  // The Company's business date at run time (Brief 14 G8, round 10 R10-G8): the calendar date on the
  // Company's wall clock, as a UTC-midnight date label (R10-G3(a)). Before Brief 14 this took the
  // zone's midnight as an instant and then `startOfDay` again, which in a UTC process landed one day
  // early at every hour: at the default 02:00 local on the 1st it billed the previous month and the
  // job then stamped the current month done, so December was never auto-invoiced.
  const nowLocal = businessDateOf(now, timeZone);

  const settings = await getOrCreateCompanySettings(companyId);
  const standard =
    settings.billingPeriodStandard ?? BILLING_PERIOD_STANDARD.LEASE_MONTHS;

  const leases = await prisma.lease.findMany({
    where: {
      companyId,
      status: LeaseStatus.ACTIVE,
      startDate: { lte: nowLocal },
      OR: [nullOrUnset('endDate', 'Lease'), { endDate: { gte: nowLocal } }],
      ...(opts.buildingIds ? { unit: { buildingId: { in: opts.buildingIds } } } : {}),
    },
    include: {
      unit: { include: { building: { select: { id: true } } } },
      tenants: {
        where: { isActive: true, role: 'PRIMARY', isDeleted: false },
        include: { tenant: true },
        take: 1,
      },
    },
  });

  const created: string[] = [];

  for (const lease of leases.filter(isLiveLease)) {
    const primaryTenant = lease.tenants[0]?.tenant;
    if (!primaryTenant) continue;

    const months = resolveBillingPeriodMonths(
      lease.billingPeriodMonths,
      lease.paymentFrequency,
    );
    const bounds = billingPeriodContaining(nowLocal, {
      standard,
      months,
      frequency: lease.paymentFrequency,
      leaseStart: lease.startDate,
    });
    if (!bounds) continue;

    const periodRent = (await leaseRentNow(lease, bounds.periodStart)).rent;
    if (!(periodRent > 0)) {
      const utilities = await invoiceUtilitiesOfRentFreePeriod(companyId, lease, bounds, utilitiesPeriod);
      if (utilities) created.push(utilities.invoiceNumber);
      continue;
    }

    // Due on the Company's Invoice Due Day of the invoice month, never before the lease starts.
    const dueDate = invoiceDueDate({
      invoiceMonth: bounds.periodStart,
      dueDay: settings.invoiceDueDay,
      leaseStart: lease.startDate,
    });
    const status = computeInvoiceStatus(periodRent, 0, dueDate);
    const rentLine = { periodStart: bounds.periodStart, periodEnd: bounds.periodEnd, dueDate, amount: periodRent, kind: 'CURRENT' as const };

    // The period check, the number and the Invoice are one money transaction: a concurrent run, or an Invoice
    // raised by hand for the same days, makes this one re-run and find the period taken. Only this lease is skipped.
    // What makes them meet is the number: every Invoice of the Company takes it from one counter row. The second
    // writer of that row is refused (MongoDB at once, PostgreSQL at REPEATABLE READ when the first commits), and its
    // re-run reads the first's Invoice. An Invoice of the tenant and Unit that names no Lease counts too.
    let skippedFor = null as string | null;
    const createdInvoice = await withCashAndBankTransaction(async (tx) => {
      skippedFor = null;
      const existing = await findExistingInvoiceForPeriod({
        companyId,
        tenantId: primaryTenant.id,
        unitId: lease.unitId,
        leaseId: lease.id,
        periodStartDate: bounds.periodStart,
        periodEndDate: bounds.periodEnd,
        orUnlinked: true,
        db: tx,
      });
      if (existing) {
        skippedFor = existing.id;
        return null;
      }
      await scheduleFollowsInvoice(tx, lease.id, [rentLine]);
      const invoiceNumber = await generateInvoiceNumber(companyId, tx);
      return tx.invoice.create({
        data: {
          companyId,
          tenantId: primaryTenant.id,
          unitId: lease.unitId,
          buildingId: unitBuildingId(lease.unit),
          leaseId: lease.id,
          invoiceNumber,
          totalAmount: periodRent,
          rentAmount: periodRent,
          securityDepositAmount: null,
          includesSecurityDeposit: false,
          paidAmount: 0,
          balance: periodRent,
          status: status as InvoiceStatus,
          rentPeriod: lease.paymentFrequency,
          dueDate,
          periodStartDate: bounds.periodStart,
          periodEndDate: bounds.periodEnd,
          rentPeriods: await billedRentPeriods(lease, [rentLine], tx),
          notes: await rentDiscountNoteNow('Auto-generated from lease rent', lease, [{ periodStart: bounds.periodStart, amount: periodRent }], tx),
        },
      });
    }, { maxAttempts: INVOICE_RUN_ATTEMPTS }).catch((err: unknown) => {
      if (isRentPeriodTaken(err)) return null;
      throw err;
    });
    if (!createdInvoice) {
      if (skippedFor) {
        const periodOf = (day: Date) =>
          billingPeriodContaining(day, { standard, months, frequency: lease.paymentFrequency, leaseStart: lease.startDate });
        await alarmIfPartBilledByHand(lease, rentLine, periodOf);
      }
      continue;
    }
    await attachPendingUtilityCharges(createdInvoice.id, { utilitiesPeriod });
    await syncInvoiceBooksNow(companyId, createdInvoice.id);
    created.push(createdInvoice.invoiceNumber);
  }

  return { createdCount: created.length, invoiceNumbers: created };
}

/**
 * The run leaves a period alone when an Invoice already bills rent on any of its days. When no Invoice of the lease's
 * own does, and the Invoices of its tenant on its Unit that name no Lease (made by hand) bill less in all than the
 * lease's rent of the period, the rest is neither billed nor shown: the Company's alarm says so, once for the lease and
 * period, and staff decide. A line that also bills days of the periods before counts for what is left of it once their
 * rent is billed, so no amount counts twice. Never throws: the run carries on.
 */
async function alarmIfPartBilledByHand(
  lease: Parameters<typeof leaseRentNow>[0] & { startDate: Date },
  period: { periodStart: Date; periodEnd: Date; amount: number },
  periodOf: (day: Date) => { periodStart: Date; periodEnd: Date } | null,
): Promise<void> {
  const { id: leaseId, companyId } = lease;
  try {
    const party = await leaseRentParty(prisma, { id: leaseId, companyId });
    if (!party) return;
    const invoices = await prisma.invoice.findMany({
      where: {
        companyId,
        ...invoicesOfLeaseOrParty({ leaseId, ...party, orUnlinked: true }),
        isDeleted: false,
        status: { not: 'CANCELLED' },
        AND: [notTrue('isUtilityOnly', 'Invoice')],
      },
      select: { id: true, invoiceNumber: true, leaseId: true, periodStartDate: true, periodEndDate: true, rentAmount: true, rentPeriods: true },
    });
    const covering = invoices
      .map((invoice) => ({ invoice, lines: invoiceRentPeriods(invoice).filter((p) => rentPeriodsClash(p, period)) }))
      .filter((c) => c.lines.length > 0)
      .sort((a, b) => a.lines[0].periodStart.getTime() - b.lines[0].periodStart.getTime() || a.invoice.invoiceNumber.localeCompare(b.invoice.invoiceNumber));
    if (covering.length === 0 || covering.some((c) => c.invoice.leaseId)) return;
    const billed = covering.flatMap((c) => c.lines);
    const lines = invoices.flatMap((invoice) => invoiceRentPeriods(invoice));
    const before = await periodsSharingLines(lease, period, lines, periodOf);
    const linesCents = billed.reduce((sum, p) => sum + toCents(p.amount), 0);
    const billedCents = rentCentsLeftFor(period, before, lines);
    if (billedCents >= toCents(period.amount)) return;
    const day = (d: Date) => d.toISOString().slice(0, 10);
    const one = covering.length === 1;
    const error = new Error(
      `${one ? 'Invoice' : 'Invoices'} ${covering.map((c) => c.invoice.invoiceNumber).join(', ')} ${one ? 'names' : 'name'} no lease and ` +
        `${one ? 'bills' : 'bill'} ${(linesCents / 100).toFixed(2)} of rent for ` +
        `${billed.map((p) => `${day(p.periodStart)} to ${day(p.periodEnd)}`).join(', ')}` +
        `${billedCents < linesCents ? `, of which ${(billedCents / 100).toFixed(2)} is left for this period after the periods before it` : ''}; the lease's rent for ` +
        `${day(period.periodStart)} to ${day(period.periodEnd)} is ${(toCents(period.amount) / 100).toFixed(2)}. ` +
        'The automatic run billed nothing more for this period.',
    );
    error.name = 'PART_PERIOD_BILLED';
    const sourceId = `${leaseId}:${day(period.periodStart)}`;
    await raisePostingFailureOnce({ companyId, operation: POSTING_FAILURE_OPERATION.RENT_PERIOD_PART_BILLED, sourceType: "LEASE", sourceId, key: sourceId, error });
  } catch (err) {
    logger.error(`Automatic invoicing: the alarm for lease ${leaseId} could not be raised`, err);
  }
}

/**
 * The lease's periods before `period` that share a rent line with the one after them, oldest first, each with its rent:
 * what its Rent Schedule row expects, never more than the lease's rent (the row of a period billed by a longer line
 * holds the whole line), so a rent raised since does not count for the months before.
 */
async function periodsSharingLines(
  lease: Parameters<typeof leaseRentNow>[0] & { startDate: Date },
  period: { periodStart: Date; periodEnd: Date },
  lines: ReadonlyArray<{ periodStart: Date; periodEnd: Date }>,
  periodOf: (day: Date) => { periodStart: Date; periodEnd: Date } | null,
): Promise<Array<{ periodStart: Date; periodEnd: Date; amount: number }>> {
  const found: Array<{ periodStart: Date; periodEnd: Date; amount: number }> = [];
  let after = period;
  while (after.periodStart > lease.startDate) {
    const earlier = periodOf(new Date(after.periodStart.getTime() - 86_400_000));
    if (!earlier || earlier.periodStart >= after.periodStart) break;
    const next = after;
    if (!lines.some((l) => rentPeriodsClash(l, earlier) && rentPeriodsClash(l, next))) break;
    const rent = (await leaseRentNow(lease, earlier.periodStart)).rent;
    const row = await prisma.rentSchedule.findFirst({
      where: { companyId: lease.companyId, leaseId: lease.id, isDeleted: false, periodStartDate: earlier.periodStart },
      select: { expectedAmount: true },
    });
    found.unshift({ ...earlier, amount: row ? Math.min(rent, row.expectedAmount) : rent });
    after = earlier;
  }
  return found;
}

/** The cents the lines bill for `period`: each period in turn takes its rent, first from the lines that end soonest. */
function rentCentsLeftFor(
  period: { periodStart: Date; periodEnd: Date; amount: number },
  before: ReadonlyArray<{ periodStart: Date; periodEnd: Date; amount: number }>,
  lines: ReadonlyArray<{ periodStart: Date; periodEnd: Date; amount: number }>,
): number {
  const left = lines.map((line) => ({ line, cents: toCents(line.amount) })).sort((a, b) => a.line.periodEnd.getTime() - b.line.periodEnd.getTime());
  for (const earlier of before) {
    let owed = toCents(earlier.amount);
    for (const l of left) {
      if (!rentPeriodsClash(l.line, earlier)) continue;
      const taken = Math.min(l.cents, owed);
      l.cents -= taken;
      owed -= taken;
    }
  }
  return left.reduce((sum, l) => sum + (rentPeriodsClash(l.line, period) ? l.cents : 0), 0);
}
