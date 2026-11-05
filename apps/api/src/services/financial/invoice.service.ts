import { startOfDay } from "date-fns";
import { notTrue } from "@/utils/mongo-filters";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  computeInvoiceStatus,
} from "./account-ledger.service";
import { billingMonthBounds } from "./billing-period-match";
import {
  cancelPaymentRecord,
  PaymentDeleteError,
} from "./payment-delete.service";
import {
  findCoveringInvoice,
  invoiceRentPeriods,
  type RentCoverageInvoice,
} from "./rent-periods";

export type ExistingPeriodInvoice = {
  id: string;
  invoiceNumber: string;
};

/**
 * Rent invoices of a lease (or tenant + unit), newest first, with the fields
 * needed to know which rent periods they cover.
 */
export async function loadRentCoverageInvoices(input: {
  companyId: string;
  tenantId?: string;
  unitId?: string;
  leaseId?: string | null;
  excludeInvoiceId?: string;
}): Promise<RentCoverageInvoice[]> {
  const entityFilter: Prisma.InvoiceWhereInput = input.leaseId
    ? { leaseId: input.leaseId }
    : { tenantId: input.tenantId, unitId: input.unitId };
  return prisma.invoice.findMany({
    where: {
      companyId: input.companyId,
      isDeleted: false,
      status: { not: "CANCELLED" },
      // A utility-only invoice never counts as a period's rent invoice.
      AND: [notTrue("isUtilityOnly")],
      ...(input.excludeInvoiceId ? { id: { not: input.excludeInvoiceId } } : {}),
      ...entityFilter,
    },
    select: {
      id: true,
      invoiceNumber: true,
      periodStartDate: true,
      periodEndDate: true,
      rentAmount: true,
      rentPeriods: true,
      isUtilityOnly: true,
      status: true,
    },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Find a non-cancelled, non-deleted invoice for the same company + lease
 * (or tenant+unit) whose rent already covers the billing period — its own
 * period or any rent period it carries (back rent + current on one invoice).
 */
export async function findExistingInvoiceForPeriod(input: {
  companyId: string;
  tenantId: string;
  unitId: string;
  leaseId?: string | null;
  periodStartDate: Date;
  periodEndDate: Date;
  /** When updating, ignore the invoice being edited. */
  excludeInvoiceId?: string;
  /** Already-loaded coverage invoices (skips the query). */
  invoices?: RentCoverageInvoice[];
}): Promise<ExistingPeriodInvoice | null> {
  const invoices = input.invoices ?? (await loadRentCoverageInvoices(input));
  const hit = findCoveringInvoice(
    input.excludeInvoiceId ? invoices.filter((i) => i.id !== input.excludeInvoiceId) : invoices,
    { periodStart: startOfDay(input.periodStartDate), periodEnd: startOfDay(input.periodEndDate) },
  );
  return hit ? { id: hit.id, invoiceNumber: hit.invoiceNumber } : null;
}

/**
 * Refresh an Invoice's paidAmount / balance / status from its counted Payments
 * (not cancelled, not refunded), inside the caller's transaction. The Rent
 * Schedule cache is refreshed separately (syncRentScheduleFromInvoice) after commit.
 */
export async function recomputeInvoiceTotals(db: Prisma.TransactionClient, invoiceId: string) {
  const invoice = await db.invoice.findFirst({ where: { id: invoiceId, isDeleted: false } });
  if (!invoice) return null;
  const payments = await db.financialPayment.findMany({
    where: { invoiceId, isDeleted: false, status: { not: "REFUNDED" } },
    select: { amount: true },
  });
  const paidAmount = Math.round(payments.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;
  const balance = Math.max(Math.round((invoice.totalAmount - paidAmount) * 100) / 100, 0);
  const status = computeInvoiceStatus(
    invoice.totalAmount,
    paidAmount,
    invoice.dueDate,
    invoice.status === "CANCELLED",
  );
  return db.invoice.update({
    where: { id: invoiceId },
    data: { paidAmount, balance, status },
  });
}

/**
 * Recompute an Invoice outside a Payment (after its charges changed), bring its
 * Journal Entry in line with its charges, and refresh its Rent Schedule period.
 */
export async function recomputeInvoiceBalances(invoiceId: string) {
  const updated = await recomputeInvoiceTotals(prisma, invoiceId);
  if (!updated) return null;
  const { syncInvoiceBooksNow } = await import("@/services/books/rent-postings.service");
  await syncInvoiceBooksNow(updated.companyId, updated.id);
  await syncRentScheduleFromInvoice(updated);
  return updated;
}

/**
 * Refresh the Rent Schedule periods an invoice covers (schedules mirror
 * invoices): every rent period it carries, else its own period.
 */
export async function syncRentScheduleFromInvoice(invoice: {
  leaseId: string | null;
  periodStartDate: Date;
  periodEndDate?: Date;
  rentPeriods?: unknown;
}) {
  if (!invoice.leaseId) return;
  const starts = new Map<number, Date>();
  starts.set(startOfDay(invoice.periodStartDate).getTime(), invoice.periodStartDate);
  const periods = invoiceRentPeriods({
    id: "",
    invoiceNumber: "",
    periodStartDate: invoice.periodStartDate,
    periodEndDate: invoice.periodEndDate ?? invoice.periodStartDate,
    rentAmount: null,
    rentPeriods: invoice.rentPeriods,
  });
  for (const p of periods) starts.set(startOfDay(p.periodStart).getTime(), p.periodStart);

  const { recomputeScheduleStatus } = await import("@/services/rent-schedule.service");
  const done = new Set<string>();
  for (const start of starts.values()) {
    const schedule = await prisma.rentSchedule.findFirst({
      where: {
        leaseId: invoice.leaseId,
        isDeleted: false,
        periodStartDate: billingMonthBounds(start),
      },
      select: { id: true },
    });
    if (!schedule || done.has(schedule.id)) continue;
    done.add(schedule.id);
    await recomputeScheduleStatus(schedule.id);
  }
}

/**
 * Permanently remove an invoice — only one the books never saw (no Journal
 * Entry for it or its Payments, i.e. before the Books Start Date). An Invoice
 * in the books is cancelled instead (ADR-0002: nothing in the books is erased).
 *
 * Side effects (same path for single DELETE and bulk):
 * - Soft-deletes linked payments and reverses account + owner ledger (balances)
 * - Resets matching rent schedule paid amount / status
 * - Deletes invoice reminders, WaafiPay rows, then the invoice row
 *
 * Blocks when non-refunded WaafiPay gateway payments exist (must refund first).
 */
export async function hardDeleteInvoice(
  companyId: string,
  invoiceId: string,
): Promise<{ invoiceNumber: string }> {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, companyId, isDeleted: false },
    select: {
      id: true,
      invoiceNumber: true,
      leaseId: true,
      periodStartDate: true,
      periodEndDate: true,
      rentPeriods: true,
      dueDate: true,
      includesSecurityDeposit: true,
      rentAmount: true,
      securityDepositAmount: true,
      totalAmount: true,
      payments: {
        where: { isDeleted: false },
        select: {
          id: true,
          amount: true,
          accountId: true,
          receiptNumber: true,
          status: true,
          gatewayReference: true,
        },
      },
    },
  });

  if (!invoice) {
    throw new Error("Invoice not found");
  }

  const gatewayBlocked = invoice.payments.find(
    (p) => p.gatewayReference && p.status !== "REFUNDED",
  );
  if (gatewayBlocked) {
    throw new Error(
      "Cannot permanently delete an invoice with WaafiPay gateway payments. Refund those payments first.",
    );
  }

  const inBooks = await prisma.journalEntry.findFirst({
    where: {
      companyId,
      OR: [
        { sourceType: "INVOICE", sourceId: invoice.id },
        { sourceType: "PAYMENT", sourceId: { in: invoice.payments.map((p) => p.id) } },
      ],
    },
    select: { id: true },
  });
  if (inBooks) {
    throw new Error(
      "This Invoice is in the books and cannot be deleted. Cancel it instead (cancel its payments first).",
    );
  }

  // Take back each payment's money and Owner Ledger effect (no books before the start date).
  for (const payment of invoice.payments) {
    try {
      await cancelPaymentRecord(companyId, payment.id, {
        reason: `Invoice ${invoice.invoiceNumber} deleted`,
        listed: false,
        skipInvoiceRecompute: true,
        ledgerDescriptionSuffix: `(invoice ${invoice.invoiceNumber} deleted)`,
      });
    } catch (err) {
      if (err instanceof PaymentDeleteError && err.status === 404) {
        continue;
      }
      throw err instanceof Error
        ? err
        : new Error("Failed to reverse linked payment during invoice delete");
    }
  }

  await prisma.$transaction([
    prisma.invoiceReminder.deleteMany({ where: { invoiceId } }),
    prisma.waafiPayTransaction.deleteMany({ where: { invoiceId } }),
    prisma.invoice.delete({ where: { id: invoiceId } }),
  ]);

  // The schedule period is no longer invoiced: reset it.
  await syncRentScheduleFromInvoice(invoice);

  return { invoiceNumber: invoice.invoiceNumber };
}


