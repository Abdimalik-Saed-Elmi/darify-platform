/**
 * What a lease's fixed discount has given so far: its rent Invoices, each with the rent periods it covers and the lease
 * discount it carries. `leaseRentForPeriod` spreads the rest over the periods not yet invoiced.
 */
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { notTrue } from "@/utils/mongo-filters";
import { invoicesOfLeaseOrParty, leaseRentParty } from "@/services/financial/invoice.service";
import { invoiceRentPeriods, serializeRentPeriods, type RentPeriod, type StoredRentPeriod } from "@/services/financial/rent-periods";
import { invoicePendingUtilityCharges } from "@/services/utility/utility-charge.service";
import type { UtilitiesPeriodMode } from "@/services/utility/utility-charge-rules";
import { resolveLeasePeriodRent } from "@/utils/lease-period";
import {
  billedUnder,
  discountGivenOn,
  leaseRentForPeriod,
  withRentDiscountNote,
  type DiscountHistory,
  type LeaseRent,
  type RentedLease,
} from "@/utils/lease-rent";

/** What the discount history reads: the lease's Invoices, and its primary tenant's on its Unit. */
type HistoryDb = Pick<Prisma.TransactionClient, "invoice" | "lease">;

/**
 * The history a lease's rent needs: none unless it has a fixed discount. As the invoicing runs count them
 * (`loadRentCoverageInvoices` with `orUnlinked`), a rent Invoice of the lease's primary tenant and Unit that names no
 * Lease bills its periods: they are not open for the discount, and what it gave counts. Each rent line carries what it
 * gave, and `own` tells the lease's own Invoices apart: `leaseRentForPeriod` counts all of theirs, and of the others
 * only the lines of the lease's term.
 */
export async function leaseDiscountHistory(
  lease: { id: string; companyId: string; discountType?: string | null; discountAmount?: number | null },
  db: HistoryDb = prisma,
): Promise<DiscountHistory> {
  if (lease.discountType !== "FIXED" || !((lease.discountAmount ?? 0) > 0)) return [];
  const party = await leaseRentParty(db, lease);
  const invoices = await db.invoice.findMany({
    where: {
      companyId: lease.companyId,
      ...invoicesOfLeaseOrParty({ leaseId: lease.id, ...party, orUnlinked: true }),
      isDeleted: false,
      status: { not: "CANCELLED" },
      AND: [notTrue("isUtilityOnly", "Invoice")],
    },
    select: { id: true, invoiceNumber: true, leaseId: true, periodStartDate: true, periodEndDate: true, rentAmount: true, rentPeriods: true },
  });
  return invoices.map((inv) => {
    const periods = invoiceRentPeriods(inv).map((p) => ({ ...p, discount: Math.round(discountGivenOn(p) * 100) / 100 }));
    return { periods, discount: periods.reduce((cents, p) => cents + Math.round(p.discount * 100), 0) / 100, own: inv.leaseId === lease.id };
  });
}

/**
 * The rent lines of a new Invoice as stored, each with what it is billed under: the period's full rent and the lease
 * discount now. A line of back rent bills what is left of its period, so its full rent is that plus its discount.
 */
export async function billedRentPeriods(
  lease: RentedLease & { id: string; companyId: string },
  lines: ReadonlyArray<RentPeriod>,
  db: HistoryDb = prisma,
  billingMonths?: number,
): Promise<StoredRentPeriod[]> {
  const history = await leaseDiscountHistory(lease, db);
  return serializeRentPeriods(
    lines.map((line) => {
      const priced = leaseRentForPeriod(lease, line.periodStart, billingMonths, history);
      const fullRent = line.kind === "BACK_RENT" ? line.amount + priced.discount : priced.fullRent;
      return { ...line, ...billedUnder(lease, fullRent) };
    }),
  );
}

/** `leaseRentForPeriod` with the lease's own history: the rent to charge for a period not yet invoiced. */
export async function leaseRentNow(
  lease: RentedLease & { id: string; companyId: string },
  periodStart: Date,
  db: HistoryDb = prisma,
  billingMonths?: number,
): Promise<LeaseRent> {
  return leaseRentForPeriod(lease, periodStart, billingMonths, await leaseDiscountHistory(lease, db));
}

/** `withRentDiscountNote` with the lease's own history. */
export async function rentDiscountNoteNow(
  notes: string | null | undefined,
  lease: RentedLease & { id: string; companyId: string },
  periods: ReadonlyArray<{ periodStart: Date; amount: number }>,
  db: HistoryDb = prisma,
  billingMonths?: number,
): Promise<string | undefined> {
  return withRentDiscountNote(notes, lease, periods, billingMonths, await leaseDiscountHistory(lease, db));
}

/**
 * A period whose whole rent the lease discount takes still bills the lease's waiting Utility Charges: on one
 * utility-only Invoice, up to the end of the utilities period the rent Invoice would have taken.
 */
export async function invoiceUtilitiesOfRentFreePeriod(
  companyId: string,
  lease: RentedLease & { id: string; companyId: string },
  rent: { periodStart: Date; periodEnd: Date },
  mode: UtilitiesPeriodMode,
): Promise<{ invoiceId: string; invoiceNumber: string } | null> {
  if (!(resolveLeasePeriodRent(lease) > 0) || !((lease.discountAmount ?? 0) > 0)) return null;
  const upTo = mode === "PREVIOUS_MONTH" ? new Date(rent.periodStart.getTime() - 1) : rent.periodEnd;
  return invoicePendingUtilityCharges({ companyId, leaseId: lease.id, upTo });
}
