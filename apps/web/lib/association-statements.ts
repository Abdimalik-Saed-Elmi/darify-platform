/**
 * Association owner statement (brief 8 section E), as the API returns it from
 * GET /api/v1/admin/associations/:associationId/owners/:personId/statement?from=YYYY-MM-DD&to=YYYY-MM-DD.
 * Money is in integer minor units (cents); `minorToMajor` turns it into the
 * amount `formatMoney` / `formatPdfMoney` expect.
 */

export type AssocStatementAllocation = {
  sequence: number;
  levyId: string;
  levyNumber: string;
  levyPeriodStart: string;
  amountMinor: number;
};

export type AssocStatementLine = {
  date: string;
  /** brief 9 AS (A2 E-1): PAYMENT_CANCELLED is the cancellation of an earlier payment (a debit line). */
  kind: "LEVY" | "PAYMENT" | "CREDIT_APPLIED" | "PAYMENT_CANCELLED";
  description: string;
  reference: string;
  debitMinor: number;
  creditMinor: number;
  balanceMinor: number;
  levyId?: string;
  paymentId?: string;
  dueDate?: string;
  allocations?: AssocStatementAllocation[];
  unappliedMinor?: number;
};

export type AssocOwnerStatement = {
  association: { id: string; name: string };
  owner: { personId: string; name: string; email: string | null; phone: string | null };
  period: { from: string; to: string };
  currency: string;
  openingBalanceMinor: number;
  closingBalanceMinor: number;
  totalLeviedMinor: number;
  totalPaidMinor: number;
  lines: AssocStatementLine[];
  arrears: {
    totalMinor: number;
    levies: {
      levyId: string;
      levyNumber: string;
      periodStart: string;
      dueDate: string;
      amountMinor: number;
      paidMinor: number;
      outstandingMinor: number;
      /** brief 9 AS (R6-D-1): reopened by a cancelled payment, and when (the latest). */
      reopened?: boolean;
      reopenedOn?: string | null;
    }[];
  };
  creditMinor: number;
  ties: boolean;
  generatedAt: string;
};

export const minorToMajor = (minor: number) => minor / 100;

export function associationOwnerStatementPath(input: {
  associationId: string;
  personId: string;
  from: string;
  to: string;
}): string {
  const q = new URLSearchParams({ from: input.from, to: input.to });
  return `/api/v1/admin/associations/${encodeURIComponent(input.associationId)}/owners/${encodeURIComponent(input.personId)}/statement?${q}`;
}
