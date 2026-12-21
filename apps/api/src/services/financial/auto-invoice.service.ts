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
import { findExistingInvoiceForPeriod, INVOICE_RUN_ATTEMPTS, isRentPeriodTaken } from '@/services/financial/invoice.service';
import {
  BILLING_PERIOD_STANDARD,
  billingPeriodContaining,
  resolveBillingPeriodMonths,
} from '@/utils/lease-period';
import { billedRentPeriods, invoiceUtilitiesOfRentFreePeriod, leaseRentNow, rentDiscountNoteNow } from '@/services/financial/lease-discount-history';
import { scheduleFollowsInvoice } from '@/services/rent-schedule.service';
import { getOrCreateCompanySettings } from '@/utils/company-settings';
import { invoiceDueDate } from '@/services/financial/invoice-dates';
import { nullOrUnset } from '@/utils/mongo-filters';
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
      isDeleted: false,
      isArchived: false,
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

  for (const lease of leases) {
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
    const createdInvoice = await withCashAndBankTransaction(async (tx) => {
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
      if (existing) return null;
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
    if (!createdInvoice) continue;
    await attachPendingUtilityCharges(createdInvoice.id, { utilitiesPeriod });
    await syncInvoiceBooksNow(companyId, createdInvoice.id);
    created.push(createdInvoice.invoiceNumber);
  }

  return { createdCount: created.length, invoiceNumbers: created };
}
