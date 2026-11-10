// Follows: lib/owner-invoices.ts (endpoint constants, query keys, types beside the screens) and
// lib/association-statements.ts (types as the API returns them). Catalogue rows 5 to 10.
// Local to the budget and levy-run routes; nothing here is computed, only read and formatted.
// The plain association read and the association list are section 2's (associations/_components/association-api.ts);
// `useAssociation(id, asOf)` here is the as-of read (?asOf=<period start>) the levy run needs, a distinct endpoint variant.

import { useQuery } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";

const ADMIN = "/api/v1/admin";

export const LEVY_API = {
  association: (id: string, asOf?: string) =>
    `${ADMIN}/associations/${id}${asOf ? `?asOf=${asOf}` : ""}`,
  periodOwners: (id: string, start: string, end: string) =>
    `${ADMIN}/associations/${id}/period-owners?periodStart=${start}&periodEnd=${end}`,
  statement: (id: string, from: string, to: string) =>
    `${ADMIN}/associations/${id}/statement?from=${from}&to=${to}`,
  budgets: (id: string) => `${ADMIN}/assoc/associations/${id}/budgets`,
  cancelBudget: (id: string, budgetId: string) =>
    `${ADMIN}/assoc/associations/${id}/budgets/${budgetId}/cancel`,
  run: (id: string) => `${ADMIN}/assoc/associations/${id}/levy-runs`,
  levies: (id: string, periodStart: string) =>
    `${ADMIN}/assoc/associations/${id}/levies?periodStart=${periodStart}`,
  exclusions: (id: string, periodStart?: string) =>
    `${ADMIN}/assoc/associations/${id}/levy-exclusions${periodStart ? `?periodStart=${periodStart}` : ""}`,
  notice: (id: string, levyId: string) =>
    `${ADMIN}/assoc/associations/${id}/levies/${levyId}/notice`,
  users: `${ADMIN}/users`,
} as const;

export const levyKeys = {
  all: ["assoc-levy"] as const,
  association: (id: string, asOf?: string) => ["assoc-levy", "association", id, asOf ?? "now"] as const,
  budgets: (id: string) => ["assoc-levy", "budgets", id] as const,
  levies: (id: string, periodStart: string) => ["assoc-levy", "levies", id, periodStart] as const,
  exclusions: (id: string, periodStart: string) => ["assoc-levy", "exclusions", id, periodStart] as const,
  periodOwners: (id: string, start: string) => ["assoc-levy", "period-owners", id, start] as const,
  statement: (id: string, from: string) => ["assoc-levy", "statement", id, from] as const,
  notice: (id: string, levyId: string) => ["assoc-levy", "notice", id, levyId] as const,
  users: ["assoc-levy", "users"] as const,
};

export type AssociationOwner = {
  ownershipId: string;
  personId: string | null;
  ownerShare: number;
  name: string | null;
  since: string;
};

export type AssociationUnit = {
  unitId: string;
  unitNumber: string | null;
  floorNumber: number | null;
  buildingId: string | null;
  joinedOn: string;
  quotaBasisPoints: number | null;
  owners: AssociationOwner[];
};

export type AssociationView = {
  id: string;
  name: string;
  periodApportionment: string;
  quotaSum: number;
  units: AssociationUnit[];
};

export type AssocBudget = {
  id: string;
  periodStart: string;
  periodEnd: string;
  periodMonths: number;
  totalMinor: number;
  memo: string | null;
  createdById: string | null;
  createdAt: string;
  cancellation: { reason: string; cancelledById: string; cancelledAt: string } | null;
};

export type LevyExclusion = {
  id: string;
  unitId: string;
  periodStart: string;
  reason: string;
  excludedById: string;
  createdAt: string;
};

export type Levy = {
  id: string;
  levyNumber: string;
  unitId: string;
  personId: string;
  amountMinor: number;
  residualMinor: number;
  basisPoints: number;
  dueDate: string;
  periodStart: string;
  periodEnd: string;
  unitAmountMinor: number | null;
  unitResidualMinor: number | null;
  reopened?: boolean;
  reopenedOn?: string | null;
};

export type RunExclusion = {
  exclusionId: string;
  unitId: string;
  reason: string;
  excludedById: string;
  excludedAt: string;
  amountMinor: number;
};

export type LevyRun = {
  id: string;
  periodStart: string;
  periodEnd: string;
  totalMinor: number;
  levyCount: number;
  dueDate: string;
  status: string;
  /** Who took each residual cent, in award order. */
  residualHistory: { units: string[]; owners: Record<string, string[]> } | null;
  unitAllocations: { unitId: string; basisPoints: number; amountMinor: number; residualMinor: number }[] | null;
  exclusions: RunExclusion[] | null;
  excludedMinor: number | null;
};

export type LevyRunResult = {
  status: "CREATED" | "RESUMED" | "EXISTS" | "IN_PROGRESS";
  run: LevyRun;
  levies: Levy[];
};

export type PeriodOwnersRow = {
  unitId: string;
  quotaBasisPoints: number | null;
  result: { issues: { kind: string }[] };
};

export type StatementShortfall = {
  runId: string;
  periodStart: string;
  unitId: string;
  unitNumber: string | null;
  reason: string;
  excludedById: string;
  excludedAt: string;
  amountMinor: number;
};

export type AssociationStatement = {
  shortfall: { totalMinor: number; lines: StatementShortfall[]; note: string | null };
};

async function get<T>(path: string, fallback: string): Promise<T> {
  const res = await apiFetch<T>(path);
  if (!res.success || res.data === undefined) throw new Error(formatApiError(res.error) || fallback);
  return res.data;
}

export const fetchBudgets = (id: string) => get<AssocBudget[]>(LEVY_API.budgets(id), "Could not load the budgets");

export function useAssociation(id: string, asOf?: string) {
  return useQuery({
    queryKey: levyKeys.association(id, asOf),
    enabled: !!id,
    queryFn: () => get<AssociationView>(LEVY_API.association(id, asOf), "Could not load the association"),
  });
}

export function useBudgets(id: string) {
  return useQuery({ queryKey: levyKeys.budgets(id), enabled: !!id, queryFn: () => fetchBudgets(id) });
}

/** Names of the company's users, to show who recorded something (`excludedById`, `createdById`...). */
export function useUserNames(): (id: string | null | undefined) => string {
  const q = useQuery({
    queryKey: levyKeys.users,
    queryFn: () => get<{ id: string; name: string }[]>(LEVY_API.users, "Could not load users"),
  });
  const map = new Map((q.data ?? []).map((u) => [u.id, u.name]));
  return (id) => (id ? map.get(id) ?? "Unknown user" : "—");
}

/** The ISO day (yyyy-MM-dd) of a UTC-midnight timestamp: levy periods are UTC days (R9-13). */
export const dayOf = (value: string | null | undefined): string => (value ?? "").slice(0, 10);

/** "yyyy-MM" of a period start. */
export const monthOf = (value: string | null | undefined): string => (value ?? "").slice(0, 7);

/** Money typed by the user, in cents (as ManualJournalForm's local `cents`). */
export const cents = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

export { formatOwnerInvoiceDate };
