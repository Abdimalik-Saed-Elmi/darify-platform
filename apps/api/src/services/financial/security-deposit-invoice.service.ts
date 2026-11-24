import prisma from "@/lib/prisma";

/**
 * Security deposit is "covered" (do not offer again) when any non-cancelled,
 * non-deleted invoice for the lease already includes the deposit.
 * Cancelled invoices free the deposit to be billed again.
 */
export async function isSecurityDepositCovered(
  companyId: string,
  leaseId: string,
  excludeInvoiceId?: string,
): Promise<boolean> {
  const existing = await prisma.invoice.findFirst({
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
 */
export function resolveInvoiceAmounts(params: {
  includeRent: boolean;
  includeSecurityDeposit: boolean;
  rentAmountInput: number;
  leaseSecurityDeposit: number | null | undefined;
}): InvoiceAmountBreakdown {
  const rentAmount = params.includeRent
    ? Math.max(0, params.rentAmountInput)
    : 0;
  const depositRaw = Number(params.leaseSecurityDeposit) || 0;
  const securityDepositAmount =
    params.includeSecurityDeposit && depositRaw > 0 ? depositRaw : 0;

  return {
    rentAmount,
    securityDepositAmount,
    totalAmount: rentAmount + securityDepositAmount,
    includesSecurityDeposit: securityDepositAmount > 0,
  };
}
