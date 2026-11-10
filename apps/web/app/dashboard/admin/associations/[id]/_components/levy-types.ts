// Follows: app/dashboard/admin/financial/_components/types.ts (route-local types and tones; catalogue rows 11-18, pattern 24)
// Types for what the association payment, arrears, statement and reconciliation endpoints return.
// Money is integer minor units (cents); `minorToMajor` turns it into what `formatMoney` expects.

import { formatMoney } from "@/lib/money";
import { minorToMajor } from "@/lib/association-statements";

/** Minor units to the web's money style ("$12.50"); the one conversion every levy screen uses. */
export const moneyMinor = (minor: number | null | undefined) => formatMoney(minorToMajor(minor ?? 0));

/** Major units typed by a person to cents (pattern 10: no shared helper exists, so a local one-liner). */
export const toCents = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

export type AssociationOwner = { ownershipId: string; personId: string | null; ownerShare: number; name: string | null; since: string };
export type AssociationUnit = {
  unitId: string;
  unitNumber: string | null;
  floorNumber: number | null;
  buildingId: string | null;
  joinedOn: string;
  quotaBasisPoints: number | null;
  owners: AssociationOwner[];
};
/** GET /api/v1/admin/associations/:id (the fields these screens read). */
export type AssociationRead = {
  id: string;
  name: string;
  moneyAccountId: string | null;
  quotaSum: number;
  units: AssociationUnit[];
};

export type LevyAllocationRow = {
  id: string;
  levyPaymentId: string;
  levyId: string;
  amountMinor: number;
  sequence: number;
  levyNumber: string | null;
  dueDate: string | null;
  periodStart: string | null;
};

/** GET /associations/:id/levy-payments */
export type LevyPaymentRow = {
  id: string;
  associationId: string;
  personId: string;
  amountMinor: number;
  appliedMinor: number;
  overpaymentMinor: number;
  receiptNumber: string;
  paidAt: string;
  accountId: string;
  paymentMethodId: string | null;
  gatewayReference: string | null;
  status: "PAID" | "CANCELLED";
  cancelledAt: string | null;
  cancelReason: string | null;
  replacesLevyPaymentId: string | null;
  notes: string | null;
  createdAt: string;
  allocations: LevyAllocationRow[];
};

export type LevyReopening = { reopenedAt: string; receiptNumber: string; amountMinor: number; reason: string };

/** GET /assoc/associations/:id/levies */
export type LevyRow = {
  id: string;
  levyRunId: string;
  unitId: string;
  personId: string;
  levyNumber: string;
  amountMinor: number;
  residualMinor: number;
  dueDate: string;
  periodStart: string;
  periodEnd: string;
  reopened: boolean;
  reopenedOn: string | null;
  reopenings: LevyReopening[];
};

export type ArrearsBuckets = { current: number; d1_30: number; d31_60: number; d60plus: number; total: number; overdue: number };
export type ArrearsRow = {
  personId: string;
  name: string;
  phone: string | null;
  openLevies: number;
  oldestDue: string | null;
  daysPastDue: number;
  buckets: ArrearsBuckets;
  ownerCreditMinor: number;
};
/** GET /associations/:id/arrears */
export type ArrearsRead = { asOf: string; rows: ArrearsRow[]; totals: ArrearsBuckets; ownerCreditMinor: number };

export type StatementShortfallLine = {
  kind: "EXCLUSION_SHORTFALL";
  runId: string;
  periodStart: string;
  unitId: string;
  unitNumber: string | null;
  reason: string;
  excludedById: string;
  excludedAt: string;
  days: { fromDay: string; toDay: string }[];
  amountMinor: number;
  description: string;
};
export type StatementUnissuedLine = {
  kind: "NOT_YET_ISSUED";
  runId: string;
  periodStart: string;
  status: string;
  plannedCount: number;
  issuedCount: number;
  amountMinor: number;
  description: string;
};
export type StatementRun = {
  runId: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  budgetMinor: number;
  leviedMinor: number;
  levyCount: number;
  excludedMinor: number;
  unissuedMinor: number;
  incomplete: boolean;
  shortfalls: StatementShortfallLine[];
};
/** GET /associations/:id/statement */
export type AssociationStatementRead = {
  association: { id: string; name: string };
  period: { from: string; to: string };
  currency: string;
  runs: StatementRun[];
  totals: { budgetedMinor: number; leviedMinor: number; shortfallMinor: number; notYetIssuedMinor: number; receivedMinor: number };
  shortfall: { totalMinor: number; lines: StatementShortfallLine[]; note: string | null };
  notYetIssued: { totalMinor: number; lines: StatementUnissuedLine[]; note: string | null };
  generatedAt: string;
};

export type ReconciliationCheckRow = { check: string; ok: boolean; line: string };
/** GET /associations/:id/reconciliations (POST answers the same row plus `failed` and `identity`). */
export type ReconciliationRow = {
  id: string;
  periodStart: string;
  periodEnd: string;
  bankMinor: number;
  fundMinor: number;
  ownersMinor: number;
  arrearsMinor: number;
  ownerCreditMinor: number;
  differenceMinor: number;
  status: "MATCHED" | "MISMATCH";
  mismatches: string[];
  createdAt: string;
  checks: ReconciliationCheckRow[] | null;
  failed?: string[];
  identity?: string;
};

/** Levy payment status tones follow the rent payment tones (pattern 14: `paymentStatusTone`, `CANCELLED_TONE`). */
export { CANCELLED_TONE } from "@/app/dashboard/admin/financial/_components/types";
export const LEVY_PAYMENT_PAID_TONE = "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15";

/** Query keys are plain strings (pattern 24). */
export const levyKeys = {
  association: (id: string) => ["association", id] as const,
  payments: (id: string) => ["levy-payments", id] as const,
  receipt: (id: string, paymentId: string) => ["levy-receipt", id, paymentId] as const,
  levies: (id: string) => ["assoc-levies", id] as const,
  arrears: (id: string, asOf: string) => ["levy-arrears", id, asOf] as const,
  statement: (id: string, from: string, to: string) => ["association-statement", id, from, to] as const,
  reconciliations: (id: string) => ["assoc-reconciliations", id] as const,
  unresolved: (id: string) => ["assoc-reconciliations-unresolved", id] as const,
};
