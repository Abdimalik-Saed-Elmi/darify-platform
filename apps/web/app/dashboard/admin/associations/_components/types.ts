// Follows: app/dashboard/admin/buildings/_components/types.ts (catalogue rows 1-4)
import { formatPercent } from "@/app/dashboard/admin/reports/_components/types";

// Shapes returned by GET /api/v1/admin/associations and GET /associations/:id (association.service.ts).

export type PeriodApportionment = "WHOLE_PERIOD" | "PRO_RATA";

export const APPORTIONMENT_LABELS: Record<PeriodApportionment, string> = {
  WHOLE_PERIOD: "Whole period",
  PRO_RATA: "Pro rata",
};

/** One row of GET /associations. Quotas are basis points (10,000 = 100%). */
export interface AssociationRow {
  id: string;
  name: string;
  propertyId: string | null;
  periodApportionment: PeriodApportionment;
  moneyAccountId: string | null;
  unitCount: number;
  quotaSum: number;
}

export interface AssociationOwner {
  ownershipId: string;
  personId: string | null;
  ownerShare: number;
  name: string | null;
  since: string;
}

export interface AssociationUnit {
  unitId: string;
  unitNumber: string | null;
  floorNumber: number | null;
  buildingId: string | null;
  joinedOn: string;
  quotaBasisPoints: number | null;
  owners: AssociationOwner[];
}

/** GET /associations/:id */
export interface AssociationDetail {
  id: string;
  name: string;
  propertyId: string | null;
  periodApportionment: PeriodApportionment;
  moneyAccountId: string | null;
  createdAt: string;
  asOf: string;
  quotaSum: number;
  units: AssociationUnit[];
  history: {
    units: { unitId: string; effectiveFrom: string; effectiveTo: string | null }[];
    quotaSchedules: {
      version: number;
      effectiveFrom: string;
      effectiveTo: string | null;
      sum: number;
      quotas: { unitId: string; basisPoints: number }[];
    }[];
  };
}

/** A row of the owners register: one Person, grouped from units[].owners[]. */
/**
 * One unit on an owner's row of the register. `buildingId` is carried (item §10.5, 23 November
 * 2026) because two units in different buildings can share a number, so "Unit 5" alone names no
 * particular unit on the one screen whose job is to say who owns what.
 */
export interface OwnerRegisterUnit {
  unitId: string;
  unitNumber: string | null;
  buildingId: string | null;
  quotaBasisPoints: number | null;
  ownerShare: number;
}

export interface OwnerRegisterRow {
  id: string; // personId, or the ownershipId when the owner has no Person
  name: string;
  since: string;
  units: OwnerRegisterUnit[];
}

/** 100% of the association's quota, in basis points. */
export const FULL_QUOTA = 10_000;

/** A quota as the system shows other shares: formatPercent, one decimal (R9-12). */
export const quotaPercent = (basisPoints: number | null | undefined) =>
  basisPoints == null ? "—" : formatPercent(basisPoints / FULL_QUOTA);
