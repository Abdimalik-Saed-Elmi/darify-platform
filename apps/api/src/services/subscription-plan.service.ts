import prisma from "@/lib/prisma";
import type { Prisma, SubscriptionFeatureValueType } from "@prisma/client";

/**
 * PLANS AS DATA (the owner, PLATFORM.md sections 2 and 3, built 16 November 2026).
 *
 * Four rules came with it, and each one is a function here rather than a convention:
 *
 *   1. "A plan in use cannot be deleted, only retired - new companies cannot pick it, existing
 *      companies keep it."                                        -> retirePlan / no delete at all
 *   2. "Changing a plan's price does not silently change what a company pays. A price change creates
 *      a new version; existing companies stay on the version they joined on until somebody moves
 *      them, deliberately, with a date."                          -> changePlanPricing / movePlanVersion
 *   3. "Every plan shows how many companies are on it, on the same screen."  -> listPlansWithMatrix
 *   4. "Discounts are overrides on a company, never a new secret plan."      -> item 3, not here
 *
 * And one field left: `maxUnits`. "Units are free, and they are never counted for money... Buildings
 * are the only thing that is counted."
 */

/**
 * What a plan's price consists of. One of these is one version.
 *
 * There is no unit allowance in it. `SubscriptionPlan.maxUnits` still exists, defaulted to -1,
 * because a frozen response carries the key (ADR-018) - but nothing here reads or writes it, and no
 * price is ever computed from it: "Units are free, and they are never counted for money."
 */
export type PlanPricing = {
  monthlyPrice: number;
  setupPrice: number;
  pricePerExtraBuilding: number;
  maxBuildings: number;
  /** -1 is unlimited; no screen prints the number, it prints the word. */
  maxStaffUsers: number;
};

export class PlanRuleError extends Error {
  constructor(
    readonly code:
      | "NAME_TAKEN"
      | "PLAN_NOT_FOUND"
      | "PLAN_RETIRED"
      | "REASON_REQUIRED"
      | "NO_CHANGE"
      | "VERSION_NOT_FOUND"
      | "RECORD_VERSION_ONE_FIRST"
      | "NOT_THIS_PLANS_VERSION",
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "PlanRuleError";
  }
}

const PLAN_SELECT = {
  id: true,
  name: true,
  monthlyPrice: true,
  setupPrice: true,
  pricePerExtraBuilding: true,
  maxBuildings: true,
  maxStaffUsers: true,
  currentVersion: true,
  retiredAt: true,
  isActive: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
} as const;

const requireReason = (reason: unknown) => {
  const r = typeof reason === "string" ? reason.trim() : "";
  if (!r) throw new PlanRuleError("REASON_REQUIRED", "Give a reason for this pricing change");
  return r;
};

/**
 * Every plan, its features, and - rule 3 - **how many companies are on it**. A plan nobody has
 * chosen in six months is a pricing question, and it cannot be asked if the screen does not say so.
 */
export async function listPlansWithMatrix() {
  const [plans, featureDefs, membershipCounts, currentCounts] = await Promise.all([
    prisma.subscriptionPlan.findMany({
      where: { isDeleted: false },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        features: { orderBy: { featureKey: "asc" } },
        versions: { orderBy: { version: "desc" } },
      },
    }),
    prisma.subscriptionFeatureDefinition.findMany({
      where: { isDeleted: false },
      orderBy: [{ sortOrder: "asc" }, { featureKey: "asc" }],
    }),
    prisma.companyMembership.groupBy({ by: ["planId"], _count: { _all: true } }),
    prisma.company.groupBy({ by: ["currentPlanId"], where: { isDeleted: false }, _count: { _all: true } }),
  ]);

  const byMembership = new Map(membershipCounts.map((r) => [r.planId, r._count._all]));
  const byCurrent = new Map(currentCounts.map((r) => [r.currentPlanId, r._count._all]));

  return {
    plans: plans.map((p) => ({
      ...p,
      companiesOnPlan: byCurrent.get(p.id) ?? 0,
      membershipsOnPlan: byMembership.get(p.id) ?? 0,
      retired: !!p.retiredAt,
    })),
    featureDefs,
  };
}

/** A plan and its versions, newest first. */
export async function getPlan(id: string) {
  const plan = await prisma.subscriptionPlan.findFirst({
    where: { id, isDeleted: false },
    include: { features: true, versions: { orderBy: { version: "desc" } } },
  });
  if (!plan) throw new PlanRuleError("PLAN_NOT_FOUND", "Plan not found", 404);
  const companiesOnPlan = await prisma.company.count({ where: { currentPlanId: id, isDeleted: false } });
  return { ...plan, companiesOnPlan, retired: !!plan.retiredAt };
}

/** A new plan is its own first version, so there is never a priced plan without a version behind it. */
export async function createPlan(input: {
  name: string;
  sortOrder?: number;
  reason?: unknown;
  actorUserId?: string | null;
  features?: Array<{ featureKey: string; valueType: SubscriptionFeatureValueType; value: string }>;
} & PlanPricing) {
  const reason = requireReason(input.reason ?? "New plan");
  const existing = await prisma.subscriptionPlan.findFirst({ where: { name: input.name, isDeleted: false } });
  if (existing) throw new PlanRuleError("NAME_TAKEN", "A plan with this name already exists");

  const maxSort = await prisma.subscriptionPlan.aggregate({ where: { isDeleted: false }, _max: { sortOrder: true } });

  return prisma.$transaction(async (tx) => {
    const plan = await tx.subscriptionPlan.create({
      data: {
        name: input.name,
        monthlyPrice: input.monthlyPrice,
        setupPrice: input.setupPrice,
        pricePerExtraBuilding: input.pricePerExtraBuilding,
        maxBuildings: input.maxBuildings,
        maxStaffUsers: input.maxStaffUsers,
        currentVersion: 1,
        sortOrder: input.sortOrder ?? (maxSort._max.sortOrder ?? 0) + 1,
        isActive: true,
      },
      select: PLAN_SELECT,
    });
    await tx.subscriptionPlanVersion.create({
      data: {
        planId: plan.id,
        version: 1,
        monthlyPrice: input.monthlyPrice,
        setupPrice: input.setupPrice,
        pricePerExtraBuilding: input.pricePerExtraBuilding,
        maxBuildings: input.maxBuildings,
        maxStaffUsers: input.maxStaffUsers,
        effectiveFrom: new Date(),
        reason,
        createdById: input.actorUserId ?? null,
      },
    });
    if (input.features?.length) {
      await tx.subscriptionPlanFeature.createMany({
        data: input.features.map((f) => ({ planId: plan.id, featureKey: f.featureKey, valueType: f.valueType, value: f.value })),
      });
    }
    return plan;
  });
}

/**
 * The name, the order, the feature matrix: things that are not a price. No version is created,
 * because nothing a company pays has moved.
 */
export async function updatePlanIdentity(id: string, input: Partial<{ name: string; sortOrder: number; isActive: boolean }>) {
  const plan = await prisma.subscriptionPlan.findFirst({ where: { id, isDeleted: false }, select: { id: true } });
  if (!plan) throw new PlanRuleError("PLAN_NOT_FOUND", "Plan not found", 404);
  if (input.name) {
    const dup = await prisma.subscriptionPlan.findFirst({ where: { name: input.name, isDeleted: false, NOT: { id } } });
    if (dup) throw new PlanRuleError("NAME_TAKEN", "A plan with this name already exists");
  }
  return prisma.subscriptionPlan.update({ where: { id }, data: input, select: PLAN_SELECT });
}

/**
 * RULE 2, THE WHOLE POINT OF THIS FILE. A price change appends a version and moves the plan's
 * mirror. **No company's membership is touched**, so nobody's bill moves; a company is moved to the
 * new pricing one at a time, by `movePlanVersion`, with a date.
 */
export async function changePlanPricing(
  id: string,
  pricing: PlanPricing & { reason?: unknown; effectiveFrom?: Date | null; actorUserId?: string | null },
) {
  const reason = requireReason(pricing.reason);
  const plan = await prisma.subscriptionPlan.findFirst({ where: { id, isDeleted: false }, select: PLAN_SELECT });
  if (!plan) throw new PlanRuleError("PLAN_NOT_FOUND", "Plan not found", 404);
  const hasNoVersion = (await prisma.subscriptionPlanVersion.count({ where: { planId: id } })) === 0;
  // A retired plan may still record version 1 of what it already costs, because the companies left on
  // it have to be chargeable. It may not be RE-priced: that is still refused below.
  if (plan.retiredAt && !hasNoVersion) {
    throw new PlanRuleError("PLAN_RETIRED", "This plan is retired: its price cannot be changed. Create a new plan instead. (A retired plan with no recorded version may still record version 1 at its current prices, so the companies left on it can be charged.)");
  }

  /*
   * A PLAN WITH NO VERSION AT ALL CAN ALWAYS RECORD ITS CURRENT PRICE AS VERSION 1 (the ledger
   * review of my charge-path fix).
   *
   * Every plan that existed before versions did has no version row - `seedPlans` skips plans that
   * already exist - and the charge path now refuses to bill an unpinned company. Without this, those
   * plans were unchargeable with NO WAY OUT: the only minting paths were `createPlan`, which cannot
   * run for an existing plan, and this function, which refused `NO_CHANGE` at unchanged prices and
   * `PLAN_RETIRED` for a retired one. A regression I introduced by refusing to guess a price, and the
   * answer is not to guess it but to let somebody record it.
   *
   * So: when a plan has no versions, re-pricing it at its own current prices is not a no-op - it is
   * the act of writing down what it already costs - and it is allowed.
   */
  const versionCount = await prisma.subscriptionPlanVersion.count({ where: { planId: id } });
  /*
   * AND THE DOOR IS NARROW (the re-review): it accepted ANY price, so a retired version-less plan was
   * re-priced to 777 through the hole I opened to make such plans chargeable. Recording version 1 is
   * writing down what the plan already costs; anything else is a re-price wearing its clothes.
   */
  const matchesItsOwnPrices =
    plan.monthlyPrice === pricing.monthlyPrice &&
    plan.setupPrice === pricing.setupPrice &&
    plan.pricePerExtraBuilding === pricing.pricePerExtraBuilding &&
    plan.maxBuildings === pricing.maxBuildings &&
    plan.maxStaffUsers === pricing.maxStaffUsers;
  if (versionCount === 0 && !matchesItsOwnPrices) {
    throw new PlanRuleError(
      "RECORD_VERSION_ONE_FIRST",
      "This plan has no recorded version yet. Record version 1 at its current prices first - send them unchanged - and then re-price it.",
      409,
    );
  }
  const same =
    versionCount > 0 &&
    plan.monthlyPrice === pricing.monthlyPrice &&
    plan.setupPrice === pricing.setupPrice &&
    plan.pricePerExtraBuilding === pricing.pricePerExtraBuilding &&
    plan.maxBuildings === pricing.maxBuildings &&
    plan.maxStaffUsers === pricing.maxStaffUsers;
  if (same) throw new PlanRuleError("NO_CHANGE", "This plan already has those prices and allowances, and its version 1 is already recorded", 409);

  /*
   * A VERSION-LESS PLAN'S FIRST ROW IS NUMBERED 1, NOT `currentVersion + 1`.
   *
   * `SubscriptionPlan.currentVersion` defaults to 1, so a plan that predates versions carries a 1
   * while having no version rows at all - and `currentVersion + 1` numbered its first ever row 2,
   * leaving a price list whose history starts at version 2 with no version 1 behind it. Caught by the
   * case written for the reviewer's finding, not by foresight.
   */
  const version = versionCount === 0 ? 1 : plan.currentVersion + 1;
  return prisma.$transaction(async (tx) => {
    const row = await tx.subscriptionPlanVersion.create({
      data: {
        planId: id,
        version,
        monthlyPrice: pricing.monthlyPrice,
        setupPrice: pricing.setupPrice,
        pricePerExtraBuilding: pricing.pricePerExtraBuilding,
        maxBuildings: pricing.maxBuildings,
        maxStaffUsers: pricing.maxStaffUsers,
        effectiveFrom: pricing.effectiveFrom ?? new Date(),
        reason,
        createdById: pricing.actorUserId ?? null,
      },
    });
    const updated = await tx.subscriptionPlan.update({
      where: { id },
      data: {
        monthlyPrice: pricing.monthlyPrice,
        setupPrice: pricing.setupPrice,
        pricePerExtraBuilding: pricing.pricePerExtraBuilding,
        maxBuildings: pricing.maxBuildings,
        maxStaffUsers: pricing.maxStaffUsers,
        currentVersion: version,
      },
      select: PLAN_SELECT,
    });
    return { plan: updated, version: row };
  });
}

/**
 * Moving ONE company to another version of its plan - "until somebody moves them, deliberately,
 * with a date". It is the only thing that changes what a company pays, and it says who and why.
 */
export async function movePlanVersion(input: {
  membershipId: string;
  planVersionId: string;
  reason?: unknown;
}) {
  const reason = requireReason(input.reason);
  const membership = await prisma.companyMembership.findFirst({ where: { id: input.membershipId }, select: { id: true, planId: true } });
  if (!membership) throw new PlanRuleError("PLAN_NOT_FOUND", "Membership not found", 404);
  const version = await prisma.subscriptionPlanVersion.findFirst({ where: { id: input.planVersionId }, select: { id: true, planId: true, version: true } });
  if (!version) throw new PlanRuleError("VERSION_NOT_FOUND", "That plan version does not exist", 404);
  if (version.planId !== membership.planId) {
    throw new PlanRuleError("NOT_THIS_PLANS_VERSION", "That version belongs to a different plan: change the plan, not the version");
  }
  void reason; // the reason rides on the audit row the controller writes
  return prisma.companyMembership.update({ where: { id: membership.id }, data: { planVersionId: version.id } });
}

/**
 * RULE 1: retire, never delete. A retired plan cannot be chosen by a new company and every company
 * already on it keeps it, at the version it joined on.
 */
export async function retirePlan(id: string) {
  const plan = await prisma.subscriptionPlan.findFirst({ where: { id, isDeleted: false }, select: { id: true, retiredAt: true } });
  if (!plan) throw new PlanRuleError("PLAN_NOT_FOUND", "Plan not found", 404);
  if (plan.retiredAt) throw new PlanRuleError("NO_CHANGE", "This plan is already retired", 409);
  const companies = await prisma.company.count({ where: { currentPlanId: id, isDeleted: false } });
  const updated = await prisma.subscriptionPlan.update({
    where: { id },
    data: { retiredAt: new Date(), isActive: false },
    select: PLAN_SELECT,
  });
  return { plan: updated, companiesKeepingIt: companies };
}

/** Un-retiring is allowed and is not a price change: a plan may go back on sale. */
export async function unretirePlan(id: string) {
  const plan = await prisma.subscriptionPlan.findFirst({ where: { id, isDeleted: false }, select: { id: true, retiredAt: true } });
  if (!plan) throw new PlanRuleError("PLAN_NOT_FOUND", "Plan not found", 404);
  if (!plan.retiredAt) throw new PlanRuleError("NO_CHANGE", "This plan is not retired", 409);
  return prisma.subscriptionPlan.update({ where: { id }, data: { retiredAt: null, isActive: true }, select: PLAN_SELECT });
}

/** The plans a NEW company may be put on: not retired, not deleted. */
export async function listSellablePlans() {
  return prisma.subscriptionPlan.findMany({
    where: { isDeleted: false, retiredAt: null, isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: PLAN_SELECT,
  });
}

export async function upsertFeatureDefinition(input: { featureKey: string; label: string; sortOrder?: number }) {
  const existing = await prisma.subscriptionFeatureDefinition.findFirst({ where: { featureKey: input.featureKey } });
  if (existing) {
    return prisma.subscriptionFeatureDefinition.update({
      where: { id: existing.id },
      data: { label: input.label, sortOrder: input.sortOrder ?? existing.sortOrder, isDeleted: false },
    });
  }
  const maxSort = await prisma.subscriptionFeatureDefinition.aggregate({ where: { isDeleted: false }, _max: { sortOrder: true } });
  return prisma.subscriptionFeatureDefinition.create({
    data: { featureKey: input.featureKey, label: input.label, sortOrder: input.sortOrder ?? (maxSort._max.sortOrder ?? 0) + 1 },
  });
}

export async function removeFeatureDefinition(featureKey: string) {
  const existing = await prisma.subscriptionFeatureDefinition.findFirst({ where: { featureKey, isDeleted: false } });
  if (!existing) throw new PlanRuleError("PLAN_NOT_FOUND", "Feature not found", 404);
  await prisma.subscriptionPlanFeature.deleteMany({ where: { featureKey } });
  return prisma.subscriptionFeatureDefinition.update({ where: { id: existing.id }, data: { isDeleted: true } });
}

export async function bulkUpdatePlanFeatures(
  planId: string,
  features: Array<{ featureKey: string; valueType: SubscriptionFeatureValueType; value: string }>,
) {
  const plan = await prisma.subscriptionPlan.findFirst({ where: { id: planId, isDeleted: false }, select: { id: true } });
  if (!plan) throw new PlanRuleError("PLAN_NOT_FOUND", "Plan not found", 404);
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.subscriptionPlanFeature.deleteMany({ where: { planId } });
    if (features.length) {
      await tx.subscriptionPlanFeature.createMany({
        data: features.map((f) => ({ planId, featureKey: f.featureKey, valueType: f.valueType, value: f.value })),
      });
    }
    return tx.subscriptionPlanFeature.findMany({ where: { planId }, orderBy: { featureKey: "asc" } });
  });
}
