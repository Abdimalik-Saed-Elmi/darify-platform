// Follows: app/dashboard/global/(pages)/plans/_components/plans-api.ts (route-local types and
// fetchers; catalogue rows 37, 38, 39).
import { apiFetch } from "@/lib/api-client";

/**
 * WHAT WE GAVE THIS ONE COMPANY, AND WHAT IT PAYS (item 3; the owner, PLATFORM.md section 2).
 *
 * The billing picture comes from the API's single calculation rather than being worked out again
 * here. His section 5 asks the review paragraph to be the sentence repeated to the client, and a
 * sentence worked out twice is worked out nowhere.
 */
export type CompanyOverride = {
  id: string;
  kind: "discount_amount" | "discount_percent" | "extra_buildings";
  amount: number | null;
  percent: number | null;
  buildings: number | null;
  startsOn: string;
  endsOn: string | null;
  reason: string;
  createdAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
};

export type BillingPicture = {
  companyId: string;
  companyName: string;
  plan: { id: string; name: string; version: number | null; retired: boolean } | null;
  pinned: { monthlyPrice: number; setupPrice: number; pricePerExtraBuilding: number; maxBuildings: number; maxStaffUsers: number } | null;
  listPrice: { monthlyPrice: number; maxBuildings: number } | null;
  buildingsUsed: number;
  buildingAllowance: number;
  extraBuildingsGranted: number;
  buildingsOverAllowance: number;
  extraBuildingCharge: number;
  discountAmount: number;
  discountPercent: number;
  effectiveMonthly: number;
  unlimitedBuildings: boolean;
};

export const overridesKey = (companyId: string) => ["global", "company-overrides", companyId] as const;
const SELLING = "/api/v1/global/selling";

export async function fetchOverrides(companyId: string, includeRevoked = false) {
  const res = await apiFetch<{ overrides: CompanyOverride[]; billing: BillingPicture }>(
    `${SELLING}/${companyId}/overrides${includeRevoked ? "?includeRevoked=true" : ""}`,
  );
  if (!res.success || !res.data) throw new Error(typeof res.error === "string" ? res.error : "Could not load the overrides");
  return res.data;
}

export type GrantInput = {
  kind: CompanyOverride["kind"];
  amount?: number;
  percent?: number;
  buildings?: number;
  endsOn?: string;
  reason: string;
};

export const grantOverride = (companyId: string, body: GrantInput) =>
  apiFetch(`${SELLING}/${companyId}/overrides`, { method: "POST", body: JSON.stringify(body) });

export const revokeOverride = (overrideId: string, reason: string) =>
  apiFetch(`${SELLING}/overrides/${overrideId}/revoke`, { method: "POST", body: JSON.stringify({ reason }) });

/** How an override reads to a person, in one line. */
export function overrideWords(o: CompanyOverride): string {
  if (o.kind === "discount_amount") return `${o.amount} off every month`;
  if (o.kind === "discount_percent") return `${o.percent}% off every month`;
  return `${o.buildings} extra building${o.buildings === 1 ? "" : "s"}`;
}
