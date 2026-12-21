import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { roundMoney } from "@/services/books/journal-rules";

/**
 * Security deposit is "covered" (do not offer again) when any non-cancelled,
 * non-deleted invoice for the lease already includes the deposit.
 * Cancelled invoices free the deposit to be billed again.
 */
export async function isSecurityDepositCovered(
  companyId: string,
  leaseId: string,
  excludeInvoiceId?: string,
  /** The transaction that will bill the deposit, when there is one. */
  db: Pick<Prisma.TransactionClient, "invoice"> = prisma,
): Promise<boolean> {
  const existing = await db.invoice.findFirst({
    where: {
      companyId,
      leaseId,
      isDeleted: false,
      includesSecurityDeposit: true,
      status: { not: "CANCELLED" },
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
