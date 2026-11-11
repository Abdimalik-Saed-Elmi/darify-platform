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
import { findExistingInvoiceForPeriod } from '@/services/financial/invoice.service';
import {
  BILLING_PERIOD_STANDARD,
  billingPeriodContaining,
  resolveBillingPeriodMonths,
  resolveLeasePeriodRent,
} from '@/utils/lease-period';
import { getOrCreateCompanySettings } from '@/utils/company-settings';
import { invoiceDueDate } from '@/services/financial/invoice-dates';
import { startOfDay } from 'date-fns';
import {
  getZonedParts,
  zonedTimeToUtc,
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
 * exists. Rent comes from the live lease (rentAmount × billing months).
 * Waiting Utility Charges are added for the previous month by default
 * (`utilitiesPeriod: "SAME_AS_RENT"` also adds the rent period's charges).
 */
export async function autoGenerateInvoicesForCompany(
  companyId: string,
  opts: { utilitiesPeriod?: UtilitiesPeriodMode } = {},
): Promise<AutoGenerateInvoicesResult> {
  const utilitiesPeriod = opts.utilitiesPeriod ?? 'PREVIOUS_MONTH';
  const company = await prisma.company.findFirst({
    where: { id: companyId, isDeleted: false },
    select: { timezone: true },
  });
  const timeZone = company?.timezone || 'UTC';
  const now = new Date();
  const zoned = getZonedParts(now, timeZone);
  const nowLocal = startOfDay(
    zonedTimeToUtc(zoned.year, zoned.month, zoned.day, 0, 0, 0, 0, timeZone),
  );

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
      OR: [{ endDate: null }, { endDate: { gte: nowLocal } }],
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

    const existing = await findExistingInvoiceForPeriod({
      companyId,
      tenantId: primaryTenant.id,
      unitId: lease.unitId,
      leaseId: lease.id,
      periodStartDate: bounds.periodStart,
      periodEndDate: bounds.periodEnd,
    });
    if (existing) continue;

    const periodRent = resolveLeasePeriodRent(lease);
    if (!(periodRent > 0)) continue;

    const invoiceNumber = await generateInvoiceNumber(companyId);
    // Due on the Company's Invoice Due Day of the invoice month, never before the lease starts.
    const dueDate = invoiceDueDate({
      invoiceMonth: bounds.periodStart,
      dueDay: settings.invoiceDueDay,
      leaseStart: lease.startDate,
    });
    const status = computeInvoiceStatus(periodRent, 0, dueDate);

    const createdInvoice = await prisma.invoice.create({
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
        notes: 'Auto-generated from lease rent',
      },
    });
    await attachPendingUtilityCharges(createdInvoice.id, { utilitiesPeriod });
    await syncInvoiceBooksNow(companyId, createdInvoice.id);
    created.push(invoiceNumber);
  }

  return { createdCount: created.length, invoiceNumbers: created };
}
