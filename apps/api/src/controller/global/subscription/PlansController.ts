import { Request, Response } from "express";
import {
  bulkUpdatePlanFeatures,
  changePlanPricing,
  createPlan,
  getPlan,
  listPlansWithMatrix,
  listSellablePlans,
  movePlanVersion,
  PlanRuleError,
  removeFeatureDefinition,
  retirePlan,
  unretirePlan,
  updatePlanIdentity,
  upsertFeatureDefinition,
} from "@/services/subscription-plan.service";
import { createAuditLog } from "@/lib/audit-log-writer";
import {
  bulkPlanFeaturesSchema,
  changePricingSchema,
  createFeatureDefSchema,
  createPlanSchema,
  movePlanVersionSchema,
  updateFeatureDefSchema,
  updatePlanSchema,
} from "@/validation/global/subscription/SubscriptionValidation";

/**
 * The Plans screen's API (the owner, PLATFORM.md section 3: "Pricing lives on a screen, not in the
 * code"). Platform staff only - these routes are mounted under /api/v1/global, which is already
 * GLOBAL_ADMIN-gated.
 *
 * Every write that moves money carries a reason, and the reason goes on an audit row, because a
 * price is a decision: "a price change creates a new version" and the version says who and why.
 */
const actor = (req: Request) => (req as unknown as { user?: { id?: string } }).user?.id ?? null;

const fail = (res: Response, error: unknown, fallback: string) => {
  if (error instanceof PlanRuleError) {
    return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
  }
  console.error(fallback, error);
  return res.status(500).json({ success: false, error: fallback });
};

export const listPlans = async (_req: Request, res: Response) => {
  try {
    return res.status(200).json({ success: true, data: await listPlansWithMatrix() });
  } catch (error) {
    return fail(res, error, "Failed to list plans");
  }
};

/** What a NEW company may be put on: the registration wizard's own list (item 5 reads this). */
export const listPlansForSale = async (_req: Request, res: Response) => {
  try {
    return res.status(200).json({ success: true, data: await listSellablePlans() });
  } catch (error) {
    return fail(res, error, "Failed to list plans");
  }
};

export const getPlanById = async (req: Request, res: Response) => {
  try {
    return res.status(200).json({ success: true, data: await getPlan(req.params.id) });
  } catch (error) {
    return fail(res, error, "Failed to fetch plan");
  }
};

export const postPlan = async (req: Request, res: Response) => {
  try {
    const parsed = createPlanSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const plan = await createPlan({ ...parsed.data, actorUserId: actor(req) });
    await createAuditLog({
      action: "CREATE",
      entityType: "SUBSCRIPTION_PLAN",
      entityId: plan.id,
      newData: { name: plan.name, monthlyPrice: plan.monthlyPrice, maxBuildings: plan.maxBuildings, version: 1 },
      description: `Created the plan ${plan.name}`,
      userId: actor(req) ?? undefined,
      ipAddress: req.socket?.remoteAddress,
      userAgent: req.get?.("user-agent"),
    });
    return res.status(201).json({ success: true, data: plan });
  } catch (error) {
    return fail(res, error, "Failed to create plan");
  }
};

/** The name and the order. A price does NOT come through here - see putPlanPricing. */
export const putPlan = async (req: Request, res: Response) => {
  try {
    const parsed = updatePlanSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const plan = await updatePlanIdentity(req.params.id, parsed.data);
    return res.status(200).json({ success: true, data: plan });
  } catch (error) {
    return fail(res, error, "Failed to update plan");
  }
};

/**
 * A PRICE CHANGE, which is a new version and not an edit (the owner, section 3, rule 2). Existing
 * companies are untouched by design; the response says how many are still on an older version, so
 * whoever just changed the price can see what they have NOT changed.
 */
export const putPlanPricing = async (req: Request, res: Response) => {
  try {
    const parsed = changePricingSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const { plan, version } = await changePlanPricing(req.params.id, {
      ...parsed.data,
      effectiveFrom: parsed.data.effectiveFrom ? new Date(parsed.data.effectiveFrom) : null,
      actorUserId: actor(req),
    });
    const full = await getPlan(plan.id);
    await createAuditLog({
      action: "UPDATE",
      entityType: "SUBSCRIPTION_PLAN",
      entityId: plan.id,
      newData: { version: version.version, monthlyPrice: version.monthlyPrice, pricePerExtraBuilding: version.pricePerExtraBuilding, maxBuildings: version.maxBuildings, reason: version.reason },
      description: `Priced the plan ${plan.name} at version ${version.version}`,
      userId: actor(req) ?? undefined,
      ipAddress: req.socket?.remoteAddress,
      userAgent: req.get?.("user-agent"),
    });
    return res.status(200).json({
      success: true,
      data: { plan: full, version, companiesStillOnOlderPricing: full.companiesOnPlan },
    });
  } catch (error) {
    return fail(res, error, "Failed to change the plan's pricing");
  }
};

/** Moving one company onto another version of its own plan, deliberately, with a reason. */
export const putMembershipPlanVersion = async (req: Request, res: Response) => {
  try {
    const parsed = movePlanVersionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const row = await movePlanVersion({ membershipId: req.params.membershipId, ...parsed.data });
    await createAuditLog({
      action: "UPDATE",
      entityType: "COMPANY_MEMBERSHIP",
      entityId: row.id,
      newData: { planVersionId: row.planVersionId, reason: parsed.data.reason },
      description: "Moved a company onto another version of its plan",
      userId: actor(req) ?? undefined,
      ipAddress: req.socket?.remoteAddress,
      userAgent: req.get?.("user-agent"),
    });
    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    return fail(res, error, "Failed to move the company's plan version");
  }
};

/** RULE 1: retire. There is no delete route at all any more. */
export const postPlanRetire = async (req: Request, res: Response) => {
  try {
    const { plan, companiesKeepingIt } = await retirePlan(req.params.id);
    await createAuditLog({
      action: "UPDATE",
      entityType: "SUBSCRIPTION_PLAN",
      entityId: plan.id,
      newData: { retiredAt: plan.retiredAt, companiesKeepingIt },
      description: `Retired the plan ${plan.name}`,
      userId: actor(req) ?? undefined,
      ipAddress: req.socket?.remoteAddress,
      userAgent: req.get?.("user-agent"),
    });
    return res.status(200).json({ success: true, data: { plan, companiesKeepingIt } });
  } catch (error) {
    return fail(res, error, "Failed to retire the plan");
  }
};

export const postPlanUnretire = async (req: Request, res: Response) => {
  try {
    const plan = await unretirePlan(req.params.id);
    return res.status(200).json({ success: true, data: plan });
  } catch (error) {
    return fail(res, error, "Failed to put the plan back on sale");
  }
};

export const listFeatureDefinitions = async (_req: Request, res: Response) => {
  try {
    const { featureDefs } = await listPlansWithMatrix();
    return res.status(200).json({ success: true, data: featureDefs });
  } catch (error) {
    return fail(res, error, "Failed to list features");
  }
};

export const postFeatureDefinition = async (req: Request, res: Response) => {
  try {
    const parsed = createFeatureDefSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    return res.status(201).json({ success: true, data: await upsertFeatureDefinition(parsed.data) });
  } catch (error) {
    return fail(res, error, "Failed to create the feature");
  }
};

export const putFeatureDefinition = async (req: Request, res: Response) => {
  try {
    const parsed = updateFeatureDefSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    return res.status(200).json({ success: true, data: await upsertFeatureDefinition({ featureKey: req.params.key, label: parsed.data.label ?? req.params.key, sortOrder: parsed.data.sortOrder }) });
  } catch (error) {
    return fail(res, error, "Failed to update the feature");
  }
};

export const deleteFeatureDefinition = async (req: Request, res: Response) => {
  try {
    return res.status(200).json({ success: true, data: await removeFeatureDefinition(req.params.key) });
  } catch (error) {
    return fail(res, error, "Failed to remove the feature");
  }
};

export const putPlanFeatures = async (req: Request, res: Response) => {
  try {
    const parsed = bulkPlanFeaturesSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    return res.status(200).json({ success: true, data: await bulkUpdatePlanFeatures(req.params.id, parsed.data.features) });
  } catch (error) {
    return fail(res, error, "Failed to set the plan's features");
  }
};
