import { UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import { grantedExtraBuildings, overrideIsLive, overrideKindOf } from "@/services/company-override.service";
import {
  STAFF_LOGIN_ROLES,
  exceedsLimit,
  isUnlimited,
  planLimitRefusal,
  resolvePlanLimits,
  type CompanyPlanLimits,
  type PlanLimitResource,
} from "./plan-limit-rules";

export {
  isStaffRole,
  needsStaffSeat,
  resolvePlanLimits,
  type PlanLimitResource,
} from "./plan-limit-rules";

/**
 * Refused by a Plan limit. `code`, `limit` and `current` keep their meaning in the 403 body
 * (ADR-018); `planName` and `requested` are added, and the sentence is the round 10 E4 one.
 */
export class PlanLimitError extends Error {
  code = "PLAN_LIMIT_EXCEEDED";
  resource: PlanLimitResource;
  limit: number;
  current: number;
  /** How many this request would add. */
  requested: number;
  /** The active Plan's name, or null without one. */
  planName: string | null;

  constructor(resource: PlanLimitResource, limit: number, current: number, requested = 1, planName: string | null = null) {
    super(planLimitRefusal({ resource, limit, current, requested, planName }));
    this.resource = resource;
    this.limit = limit;
    this.current = current;
    this.requested = requested;
    this.planName = planName;
  }
}

const STAFF_ROLES = STAFF_LOGIN_ROLES as UserRole[];

/**
 * The effective limits for a Company: the included count PLUS its live `extra_buildings` grants.
 *
 * The grants were missing here until 18 November 2026 (his item 2), so the override that carries a
 * reason, a date and a granter moved the BILL and not the LIMIT. `overrideIsLive` and
 * `grantedExtraBuildings` are the same two functions the bill uses, deliberately: a limit and a
 * charge that disagree about which grants are live is the same defect one layer down.
 *
 * Without an active Plan, Buildings fall back to Company.maxBuildings (plus grants) and Units are
 * uncapped — see plan-limit-rules.ts.
 */
export async function getCompanyPlanLimits(
  companyId: string,
): Promise<CompanyPlanLimits> {
  const [company, overrides] = await Promise.all([
    prisma.company.findUnique({
      where: { id: companyId },
      select: {
        maxBuildings: true,
        currentPlan: {
          select: {
            name: true,
            maxBuildings: true,
            maxUnits: true,
            maxStaffUsers: true,
            isActive: true,
          },
        },
      },
    }),
    /*
     * #108: the Company's overrides, the kind compared in JS by its MongoDB spelling. On PostgreSQL `kind` is an enum
     * (CompanyOverrideKind, client value EXTRA_BUILDINGS, stored @map("extra_buildings")) and the ADR-018 shim does not
     * translate enum values, so `where: { kind: "extra_buildings" }` was refused by the client - every unit and
     * building create answered 500 on PostgreSQL before this (found by the #108 Express-vs-Express dry run). On MongoDB
     * the answer is unchanged: the same rows survive the filter.
     * #153: the kind is read through `overrideKindOf`, the one spelling the bill reads too (company-override.service.ts),
     * in place of this file's own lower-casing - so the limit and the bill can never disagree on which rows are grants.
     */
    prisma.companyOverride.findMany({
      where: { companyId },
      select: { kind: true, amount: true, percent: true, buildings: true, startsOn: true, endsOn: true, revokedAt: true },
    }),
  ]);

  const at = new Date();
  const live = overrides.filter((o) => overrideKindOf(o.kind) === "extra_buildings" && overrideIsLive(o, at));
  return resolvePlanLimits(company, grantedExtraBuildings(live));
}

export async function checkPlanLimit(
  companyId: string,
  resource: PlanLimitResource,
  increment = 1,
): Promise<void> {
  const limits = await getCompanyPlanLimits(companyId);

  if (resource === "buildings") {
    const limit = limits.maxBuildings;
    if (isUnlimited(limit)) return;

    const current = await prisma.building.count({
      where: { companyId, isDeleted: false },
    });

    if (exceedsLimit(current, increment, limit)) {
      throw new PlanLimitError("buildings", limit, current, increment, limits.planName);
    }
    return;
  }

  if (resource === "units") {
    /*
     * UNITS ARE NEVER COUNTED (the owner's un-record ruling 4, 16 November 2026):
     *
     *   "The 20-flat cap comes out. `checkPlanLimit("units")` enforces a limit against my own ruling
     *    that units are never counted. REMOVE THE CAP, NOT THE FIELD - the field is pinned in a frozen
     *    response and you were right to leave it."
     *
     * `subscription-plan.service.ts` already said so in words - "There is no unit allowance in it...
     * nothing here reads or writes it, and no price is ever computed from it: Units are free, and they
     * are never counted for money" - while this function went on enforcing whatever `maxUnits`
     * happened to hold. `src/prisma/seed.ts:45` holds 20, so a seeded company met a wall at twenty
     * units that no price and no ruling put there.
     *
     * The field stays: `SubscriptionPlan.maxUnits` is in a frozen response (ADR-018) and
     * `limits.maxUnits` is still read by the screens that display an allowance. Only the REFUSAL goes.
     * `PlanLimitError`'s "units" case stays with it, for the same reason - a frozen shape is not a
     * tidy-up.
     */
    return;
  }

  if (resource === "staff") {
    const limit = limits.maxStaffUsers;
    if (isUnlimited(limit)) return;

    const current = await prisma.user.count({
      where: {
        companyId,
        isDeleted: false,
        role: { in: STAFF_ROLES },
      },
    });

    if (exceedsLimit(current, increment, limit)) {
      throw new PlanLimitError("staff", limit, current, increment, limits.planName);
    }
  }
}
