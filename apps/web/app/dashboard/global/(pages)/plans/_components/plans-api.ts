// Follows: app/dashboard/global/(pages)/modules/_components/modules-api.ts (route-local types and
// fetchers; catalogue rows 37, 38, 39).
import { apiFetch } from "@/lib/api-client";

/**
 * THE PLANS SCREEN'S READS AND WRITES (the owner, PLATFORM.md section 3: "Pricing lives on a screen,
 * not in the code").
 *
 * Two shapes matter here and they are not the same thing:
 *   - a **plan** carries the price a NEW company would be sold today;
 *   - a **version** is one priced snapshot, and what an EXISTING company pays is the version its
 *     membership is pinned to. "Changing a plan's price does not silently change what a company
 *     pays."
 */
export type PlanVersion = {
  id: string;
  version: number;
  monthlyPrice: number;
  setupPrice: number;
  pricePerExtraBuilding: number;
  maxBuildings: number;
  maxStaffUsers: number;
  effectiveFrom: string;
  reason: string;
  createdAt: string;
};

export type Plan = {
  id: string;
  name: string;
  monthlyPrice: number;
  setupPrice: number;
  pricePerExtraBuilding: number;
  maxBuildings: number;
  maxStaffUsers: number;
  currentVersion: number;
  retiredAt: string | null;
  retired: boolean;
  isActive: boolean;
  sortOrder: number;
  companiesOnPlan: number;
  versions?: PlanVersion[];
};

export type PlansData = { plans: Plan[]; featureDefs: Array<{ id: string; featureKey: string; label: string }> };

export const PLANS_KEY = ["global", "plans"] as const;
export const PLANS_PATH = "/api/v1/global/plans";

export async function fetchPlans(): Promise<PlansData> {
  const res = await apiFetch<PlansData>(PLANS_PATH);
  if (!res.success || !res.data) throw new Error(typeof res.error === "string" ? res.error : "Could not load the plans");
  return res.data;
}

export type PricingInput = {
  monthlyPrice: number;
  setupPrice: number;
  pricePerExtraBuilding: number;
  maxBuildings: number;
  maxStaffUsers: number;
};

export const createPlan = (body: PricingInput & { name: string; reason: string }) =>
  apiFetch(PLANS_PATH, { method: "POST", body: JSON.stringify(body) });

export const changePricing = (id: string, body: PricingInput & { reason: string }) =>
  apiFetch(`${PLANS_PATH}/${id}/pricing`, { method: "PUT", body: JSON.stringify(body) });

export const retirePlan = (id: string) => apiFetch(`${PLANS_PATH}/${id}/retire`, { method: "POST" });
export const unretirePlan = (id: string) => apiFetch(`${PLANS_PATH}/${id}/unretire`, { method: "POST" });

/**
 * An allowance in words a person can read out to a client (his section 3: "no screen ever prints a
 * negative number as a limit. Unlimited is the word Unlimited"). The same rule as the registration
 * wizard's, and the two screens say it the same way on purpose.
 */
export function allowanceWords(value: number | null | undefined, noun: string): string {
  if (value === null || value === undefined || value < 0) return `Unlimited ${noun}s`;
  return `${value} ${noun}${value === 1 ? "" : "s"}`;
}
