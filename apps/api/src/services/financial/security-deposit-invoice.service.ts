import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { roundMoney } from "@/services/books/journal-rules";
import { invoicesOfLeaseOrParty, leaseRentParty } from "@/services/financial/invoice.service";

/**
 * The Invoices that bill a lease's Security Deposit: its own, and those of its active primary tenant on its Unit that
 * name no Lease (made by hand) and bill the lease's term, the same rule as the invoicing runs (`invoicesOfLeaseOrParty`).
 * So one for the days before a renewal (to the renewal's first day included) is the earlier lease's, and the renewal
 * still bills its own deposit. A tenant's first lease on the Unit has no earlier one to leave it to: one that ends on
 * its first day, or bills the day before, is its own, and the deposit is not billed twice. A cancelled or deleted lease
 * is no earlier one; an archived one is, as it ran. Not deleted, not cancelled: a cancelled Invoice frees the deposit to
 * be billed again.
 */
export async function depositInvoicesWhere(
  companyId: string,
  leaseId: string,
  db: Pick<Prisma.TransactionClient, "lease"> = prisma,
): Promise<Prisma.InvoiceWhereInput> {
  const party = await leaseRentParty(db, { id: leaseId, companyId });
  // `isDeleted` is judged on the rows as read: a MongoDB document may lack it (live-lease.ts).
  const before = party
    ? await db.lease.findMany({
        where: {
          companyId,
          unitId: party.unitId,
          id: { not: leaseId },
          startDate: { lt: party.term.startDate },
          status: { not: "CANCELLED" },
          tenants: { some: { tenantId: party.tenantId } },
        },
        select: { isDeleted: true, tenants: { where: { tenantId: party.tenantId }, select: { isDeleted: true } } },
      })
    : [];
  const earlier = before.some((l) => l.isDeleted !== true && l.tenants.some((t) => t.isDeleted !== true));
  const term = party && !earlier ? { ...party.term, startDate: new Date(party.term.startDate.getTime() - 86_400_000) } : party?.term;
  return {
    companyId,
    ...invoicesOfLeaseOrParty({ leaseId, ...party, term, orUnlinked: true }),
    isDeleted: false,
    includesSecurityDeposit: true,
    status: { not: "CANCELLED" },
  };
}

/** The Security Deposit is "covered" (not offered or billed again) when an Invoice of `depositInvoicesWhere` bills it. */
export async function isSecurityDepositCovered(
  companyId: string,
  leaseId: string,
  excludeInvoiceId?: string,
  /** The transaction that will bill the deposit, when there is one. */
  db: Pick<Prisma.TransactionClient, "invoice" | "lease"> = prisma,
): Promise<boolean> {
  const existing = await db.invoice.findFirst({
    where: {
      ...(await depositInvoicesWhere(companyId, leaseId, db)),
      ...(excludeInvoiceId ? { id: { not: excludeInvoiceId } } : {}),
    },
    select: { id: true },
  });
  return !!existing;
}

export type InvoiceAmountBreakdown = {
  rentAmount: number;
  securityDepositAmount: number;
  totalAmount: number;
  includesSecurityDeposit: boolean;
};

/**
 * Resolve rent + deposit amounts for invoice creation.
 * `rentAmountInput` is the period rent (legacy `totalAmount` when rent-only).
 * Every amount is in cents: each line is rounded, and the total is the rounded sum of the rounded lines
 * (500 + 291.67 is 791.6700000000001 in floating point, and is stored as 791.67).
 */
export function resolveInvoiceAmounts(params: {
  includeRent: boolean;
  includeSecurityDeposit: boolean;
  rentAmountInput: number;
  leaseSecurityDeposit: number | null | undefined;
}): InvoiceAmountBreakdown {
  const rentAmount = params.includeRent
    ? roundMoney(Math.max(0, params.rentAmountInput))
    : 0;
  const depositRaw = roundMoney(Number(params.leaseSecurityDeposit) || 0);
  const securityDepositAmount =
    params.includeSecurityDeposit && depositRaw > 0 ? depositRaw : 0;

  return {
    rentAmount,
    securityDepositAmount,
    totalAmount: roundMoney(rentAmount + securityDepositAmount),
    includesSecurityDeposit: securityDepositAmount > 0,
  };
}
