import { startOfDay } from "date-fns";
import { notTrue, nullOrUnset } from "@/utils/mongo-filters";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { violatesExclusionConstraint } from "@/lib/unique-violation";
import {
  computeInvoiceStatus,
} from "./account-ledger.service";
import { withCashAndBankTransaction } from "./cash-and-bank-posting.service";
import { billingMonthBounds } from "./billing-period-match";
import {
  findCoveringInvoice,
  invoiceRentPeriods,
  type RentCoverageInvoice,
} from "./rent-periods";

export type ExistingPeriodInvoice = {
  id: string;
  invoiceNumber: string;
};

/** A lease's term: its first day and its last (null: open-ended). */
export type LeaseTerm = { startDate: Date; endDate: Date | null };

const DAY_MS = 86_400_000;
/** The day a stored date means, as utils/lease-rent.ts reads it: one stored at the Company's midnight is that day's. */
const utcDay = (d: Date) => Math.round(d.getTime() / DAY_MS) * DAY_MS;

/**
 * When an Invoice that names no Lease bills a lease's term: its rent period has a day in the term other than a last day
 * that is the term's first. It starts on or before the term's last day, and starts on or after the term's first day or
 * ends after it. The days just before a lease (1 to 31 December, or 1 December to 1 January, ahead of a lease from 1
 * January) are the earlier lease's, not this one's: the days rentPeriodsClash, which the runs judge by, counts too.
 */
function unlinkedInTerm(term: LeaseTerm): Prisma.InvoiceWhereInput[] {
  const first = utcDay(term.startDate);
  return [
    ...(term.endDate ? [{ periodStartDate: { lt: new Date(utcDay(term.endDate) + DAY_MS) } }] : []),
    { OR: [{ periodStartDate: { gte: new Date(first) } }, { periodEndDate: { gte: new Date(first + DAY_MS) } }] },
  ];
}

/**
 * Whose Invoices: a lease's own, or with `orUnlinked` also those of its tenant and Unit that name no Lease (made by
 * hand), as the invoicing runs count them; without a lease, the tenant and Unit's. With the lease's `term`, one that
 * names no Lease counts only when it bills that term (`unlinkedInTerm`), so two leases of the same tenant on the same
 * Unit never both count it.
 */
export function invoicesOfLeaseOrParty(input: {
  leaseId?: string | null;
  tenantId?: string;
  unitId?: string;
  orUnlinked?: boolean;
  term?: LeaseTerm | null;
}): Prisma.InvoiceWhereInput {
  const ofTenantAndUnit = { tenantId: input.tenantId, unitId: input.unitId };
  // Both ids are required: Prisma drops an undefined one, and the filter would then match other tenants' invoices.
  const unlinkedToo = input.orUnlinked && !!input.tenantId && !!input.unitId;
  const unlinked = { ...ofTenantAndUnit, AND: [nullOrUnset("leaseId", "Invoice"), ...(input.term ? unlinkedInTerm(input.term) : [])] };
  return !input.leaseId
    ? ofTenantAndUnit
    : unlinkedToo
      ? { OR: [{ leaseId: input.leaseId }, unlinked] }
      : { leaseId: input.leaseId };
}

/**
 * The tenant and Unit whose Invoices that name no Lease count as a lease's own, and the lease's term they must bill:
 * its active primary tenant on its Unit, the same rule as the invoicing runs. Null for a lease of another Company, or
 * one with no active primary tenant.
 */
export async function leaseRentParty(
  db: Pick<Prisma.TransactionClient, "lease">,
  lease: { id: string; companyId: string },
): Promise<{ tenantId: string; unitId: string; term: LeaseTerm } | null> {
  const own = await db.lease.findFirst({
    where: { id: lease.id, companyId: lease.companyId },
    select: { unitId: true, startDate: true, endDate: true, tenants: { where: { isActive: true, role: "PRIMARY", isDeleted: false }, select: { tenantId: true }, take: 1 } },
  });
  const tenantId = own?.tenants[0]?.tenantId;
  return own?.unitId && tenantId ? { tenantId, unitId: own.unitId, term: { startDate: own.startDate, endDate: own.endDate ?? null } } : null;
}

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
  /**
   * For the invoicing runs, with a leaseId: also the tenant + unit's invoices that name no Lease (made by hand), those
   * that bill the lease's term (`term`, else read from the lease).
   */
  orUnlinked?: boolean;
  term?: LeaseTerm | null;
  /** The transaction that will write the Invoice: a check that decides a write reads where the write happens. */
  db?: Pick<Prisma.TransactionClient, "invoice" | "lease">;
}): Promise<RentCoverageInvoice[]> {
  const db = input.db ?? prisma;
  const term =
    input.term !== undefined || !input.orUnlinked || !input.leaseId
      ? input.term
      : await db.lease.findFirst({ where: { id: input.leaseId, companyId: input.companyId }, select: { startDate: true, endDate: true } });
  const entityFilter = invoicesOfLeaseOrParty({ ...input, term });
  return db.invoice.findMany({
    where: {
      companyId: input.companyId,
      isDeleted: false,
      status: { not: "CANCELLED" },
      // A utility-only invoice never counts as a period's rent invoice.
      AND: [notTrue("isUtilityOnly", "Invoice")],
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
  /** As loadRentCoverageInvoices. */
  orUnlinked?: boolean;
  /** Already-loaded coverage invoices (skips the query). */
  invoices?: RentCoverageInvoice[];
  /** The transaction that will write the Invoice. */
  db?: Pick<Prisma.TransactionClient, "invoice" | "lease">;
}): Promise<ExistingPeriodInvoice | null> {
  const invoices = input.invoices ?? (await loadRentCoverageInvoices(input));
  const hit = findCoveringInvoice(
    input.excludeInvoiceId ? invoices.filter((i) => i.id !== input.excludeInvoiceId) : invoices,
    { periodStart: startOfDay(input.periodStartDate), periodEnd: startOfDay(input.periodEndDate) },
  );
  return hit ? { id: hit.id, invoiceNumber: hit.invoiceNumber } : null;
}

/** The PostgreSQL constraint behind the rule (prisma/migrations-postgres/0006_one_invoice_per_rent_period.sql). */
export const RENT_PERIOD_CONSTRAINT = "invoice_lease_rent_period_live_excl";

/**
 * The database refused an Invoice because another live Invoice of the lease bills rent for one of its days.
 * The check in the writing transaction answers first; this is what is left when two writers pass it together.
 */
export const isRentPeriodTaken = (err: unknown): boolean => violatesExclusionConstraint(err, RENT_PERIOD_CONSTRAINT);

/**
 * How often an invoicing run re-runs one lease's transaction. Two runs of a Company take turns at its invoice number
 * counter, lease after lease, and one attempt is lost each time the other commits first; a run that gave up would leave
 * the rest of its leases unbilled.
 */
export const INVOICE_RUN_ATTEMPTS = 10;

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
  // A cancelled Invoice owes nothing, whatever is paid or refunded on it afterwards (cancelling set its balance to 0).
  const balance = invoice.status === "CANCELLED" ? 0 : Math.max(Math.round((invoice.totalAmount - paidAmount) * 100) / 100, 0);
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
  // Read and written in one money transaction: a Payment, an edit or a cancel landing in between re-runs it.
  const updated = await withCashAndBankTransaction((tx) => recomputeInvoiceTotals(tx, invoiceId));
  if (!updated) return null;
  const { syncInvoiceBooksNow } = await import("@/services/financial/rent-postings.service");
  await syncInvoiceBooksNow(updated.companyId, updated.id);
  await syncRentScheduleFromInvoice(updated);
  return updated;
}

/**
 * Refresh the Rent Schedule periods an invoice covers (schedules mirror
 * invoices): every rent period it carries, else its own period.
 */
export async function syncRentScheduleFromInvoice(invoice: {
  companyId: string;
  tenantId: string;
  unitId: string;
  leaseId: string | null;
  periodStartDate: Date;
  periodEndDate?: Date;
  rentPeriods?: unknown;
}) {
  // An Invoice that names no Lease bills the periods of the leases whose active primary tenant it is for, on its Unit.
  const leaseIds = invoice.leaseId
    ? [invoice.leaseId]
    : (
        await prisma.lease.findMany({
          where: {
            companyId: invoice.companyId,
            unitId: invoice.unitId,
            tenants: { some: { tenantId: invoice.tenantId, isActive: true, role: "PRIMARY", isDeleted: false } },
          },
          select: { id: true },
        })
      ).map((l) => l.id);
  for (const leaseId of leaseIds) await syncLeaseSchedulesOfInvoice(leaseId, invoice);
}

async function syncLeaseSchedulesOfInvoice(
  leaseId: string,
  invoice: { periodStartDate: Date; periodEndDate?: Date; rentPeriods?: unknown },
) {
  const starts = new Map<number, { start: Date; end: Date }>();
  starts.set(startOfDay(invoice.periodStartDate).getTime(), { start: invoice.periodStartDate, end: invoice.periodStartDate });
  const periods = invoiceRentPeriods({
    id: "",
    invoiceNumber: "",
    periodStartDate: invoice.periodStartDate,
    periodEndDate: invoice.periodEndDate ?? invoice.periodStartDate,
    rentAmount: null,
    rentPeriods: invoice.rentPeriods,
  });
  for (const p of periods) starts.set(startOfDay(p.periodStart).getTime(), { start: p.periodStart, end: p.periodEnd });

  const { recomputeScheduleStatus } = await import("@/services/rent-schedule.service");
  const done = new Set<string>();
  for (const { start, end } of starts.values()) {
    // Every period that may show this line: those that start in its month, or, by the week, from the week it starts in
    // to its last day.
    const month = billingMonthBounds(start);
    const schedules = await prisma.rentSchedule.findMany({
      where: {
        leaseId,
        isDeleted: false,
        periodStartDate: { gte: new Date(month.gte.getTime() - 6 * DAY_MS), lte: end > month.lte ? end : month.lte },
      },
      select: { id: true },
    });
    for (const schedule of schedules) {
      if (done.has(schedule.id)) continue;
      done.add(schedule.id);
      await recomputeScheduleStatus(schedule.id);
    }
  }
}

// Tier 2 M9: hardDeleteInvoice was removed. Nothing is hard-deleted; a wrong
// Invoice is cancelled (InvoiceController.cancelInvoice), which keeps the row.


