// Follows: app/dashboard/admin/real-estate/titles/_components/title-types.ts (route-local types and labels, catalogue pattern 24)
// The shapes of the three building-attachment reads and writes (Brief 16 contract sections 3.1 to 3.3). Dates are
// "YYYY-MM-DD" day keys; money is integer minor units (ADR-010); a quorum is held in basis points.

import type { ModuleUse } from "@/app/dashboard/admin/module-access/_components/module-access-api";

export type BusinessKey = "sales" | "assoc" | "pm";

export const BUSINESS_NAME: Record<BusinessKey, string> = {
  sales: "Real Estate",
  assoc: "Association Management",
  pm: "Property Management",
};

export type SellMode = "UNIT_BY_UNIT" | "WHOLE";
export type Capacity = "PRINCIPAL" | "AGENT";
export type VotingRule = "BY_QUOTA" | "ONE_PER_UNIT";
export type SharedPartKind = "LIFT" | "STAIRS" | "ROOF" | "WATER_PUMP" | "GENERATOR" | "GUARD_HOUSE" | "GROUNDS" | "OTHER";
export type Office = "CHAIR" | "TREASURER" | "SECRETARY" | "MEMBER";

export const SELL_MODE_LABELS: Record<SellMode, string> = {
  UNIT_BY_UNIT: "Unit by unit",
  WHOLE: "As one item",
};
export const CAPACITY_LABELS: Record<Capacity, string> = {
  PRINCIPAL: "Sukaan is the owner (principal)",
  AGENT: "Sukaan is the agent",
};
export const VOTING_RULE_LABELS: Record<VotingRule, string> = {
  BY_QUOTA: "By participation quota",
  ONE_PER_UNIT: "One vote per unit",
};
export const SHARED_PART_LABELS: Record<SharedPartKind, string> = {
  LIFT: "Lift",
  STAIRS: "Stairs",
  ROOF: "Roof",
  WATER_PUMP: "Water pump",
  GENERATOR: "Generator",
  GUARD_HOUSE: "Guard house",
  GROUNDS: "Grounds",
  OTHER: "Other",
};
export const OFFICE_LABELS: Record<Office, string> = {
  CHAIR: "Chair",
  TREASURER: "Treasurer",
  SECRETARY: "Secretary",
  MEMBER: "Member",
};

/** The attachment reads: GET .../attachments answers { periods: [...] } for each business. */
export type SalesPeriod = {
  id: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  sellMode: SellMode;
  capacity: Capacity;
  costMinor: number | null;
  askingPriceMinor: number | null;
  currency: string;
  offerTerms: string | null;
  description: string | null;
  viewingArrangements: string | null;
  unitCount: number;
  soldCount: number;
  soldTotalMinor: number;
};

export type SharedPartRead = { id: string; kind: SharedPartKind; name: string; note?: string | null; effectiveFrom?: string; effectiveTo?: string | null };
export type CommitteeRead = { id: string; personId: string; name: string; office: Office; effectiveFrom: string; effectiveTo: string | null };

export type AssocPeriod = {
  id: string;
  associationId: string;
  associationName: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  foundedOn: string | null;
  bylawsDatedOn: string | null;
  bylawsDocumentId: string | null;
  votingRule: VotingRule;
  quorumBasisPoints: number | null;
  unitCount: number;
  sharedParts: SharedPartRead[];
  committee: CommitteeRead[];
};

export type PmPeriod = {
  id: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  unitCount: number;
  unitIds: string[];
};

export type AnyPeriod = SalesPeriod | AssocPeriod | PmPeriod;

/** A period is open while it has no end day. */
export const isOpen = (p: { effectiveTo: string | null }) => !p.effectiveTo;

/** One of this building's units, as the step needs it (from GET /admin/units, filtered to the building). */
export type BuildingUnitOption = { id: string; unitNumber: string; floorNumber: number };

/** What the person typed, per business. Strings stay strings until they are sent. */
export type CommitteeDraft = { key: string; personId: string; name: string; office: Office; from: string; to: string };

export type SalesDraft = {
  on: boolean;
  from: string;
  sellMode: SellMode;
  capacity: Capacity;
  cost: string;
  asking: string;
  offerTerms: string;
  description: string;
  viewing: string;
};

export type AssocDraft = {
  on: boolean;
  from: string;
  foundedOn: string;
  bylawsDatedOn: string;
  votingRule: VotingRule;
  quorumPercent: string;
  parts: Partial<Record<SharedPartKind, boolean>>;
  otherName: string;
  committee: CommitteeDraft[];
  /** unitId -> percent typed. Edit mode only. */
  quotas: Record<string, string>;
};

export type PmDraft = { on: boolean; from: string; unitIds: string[] };

export type BusinessesDraft = { sales: SalesDraft; assoc: AssocDraft; pm: PmDraft };

export const emptyDraft = (today: string): BusinessesDraft => ({
  sales: { on: false, from: today, sellMode: "UNIT_BY_UNIT", capacity: "PRINCIPAL", cost: "", asking: "", offerTerms: "", description: "", viewing: "" },
  assoc: {
    on: false,
    from: today,
    foundedOn: "",
    bylawsDatedOn: "",
    votingRule: "BY_QUOTA",
    quorumPercent: "",
    parts: {},
    otherName: "",
    committee: [],
    quotas: {},
  },
  pm: { on: false, from: today, unitIds: [] },
});

/** Money typed in major units to minor units: the local converter of pattern 10 (ManualJournalForm.tsx:33-36). */
export const cents = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

/** A percent typed by the user to basis points (10,000 = 100%), as AssociationForm.tsx does. */
export const basisPoints = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

/** The business is not usable: its row stays and is shown locked (pm is never switched, ADR-027). */
export const isLocked = (use: ModuleUse) => use === "none";

/** What one business's save did. */
export type BusinessFailure = { business: BusinessKey; message: string; code?: string };
