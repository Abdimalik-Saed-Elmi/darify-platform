import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { PlanRuleError } from "@/services/subscription-plan.service";
import {
  bulkPlanFeaturesSchema,
  changePricingSchema,
  createFeatureDefSchema,
  createPlanSchema,
  movePlanVersionSchema,
  updateFeatureDefSchema,
  updatePlanSchema,
} from "@/validation/global/subscription/SubscriptionValidation";
import { CATALOGUE_AUDIT_TRAIL, PLAN_CATALOGUE, type CatalogueAuditTrail, type PlanCatalogue } from "../application/catalogue";
import {
  FEATURE_BY_KEY_ROUTE,
  FEATURES_ROUTE,
  MEMBERSHIP_VERSION_ROUTE,
  PLAN_BY_ID_ROUTE,
  PLAN_FEATURES_ROUTE,
  PLAN_PRICING_ROUTE,
  PLAN_RETIRE_ROUTE,
  PLAN_UNRETIRE_ROUTE,
  PLANS_FOR_SALE_ROUTE,
  PLANS_ROUTE,
} from "./catalogue.routes";

type GuardedRequest = Request & { user?: { id?: string } };

/**
 * THE PLANS ON NESTJS (#204, P3 M25), on the global mount: platform staff only. Each handler starts where its Express
 * handler started (PlansController.ts at the pinned ref) and answers what it answered:
 *
 *   the request schema refuses   -> 400 { success:false, error: <zod fieldErrors> }
 *   a plan rule refuses          -> its status { success:false, error, code }   (PlanRuleError)
 *   written / read               -> 201 / 200 { success:true, data }
 *   anything else - a failing audit write after the row included -> 500 { success:false, error: <the handler's words> }
 *
 * and ONE answer the owner ruled differently (ruling 6 by analogy, the foreign key - taken on the recommendation
 * 17 Dec): a feature value naming no feature definition -> 400 { success:false, error, code: "FEATURE_NOT_DEFINED" },
 * nothing written. MongoDB stored such a value; PostgreSQL's subscription_plan_feature_feature_key_fkey refuses it.
 *
 * The methods are declared in plansRoutes.ts's order, so /for-sale and /features are matched before /:id, as there.
 */
@Controller()
export class PlansController {
  constructor(
    @Inject(PLAN_CATALOGUE) private readonly plans: PlanCatalogue,
    @Inject(CATALOGUE_AUDIT_TRAIL) private readonly audit: CatalogueAuditTrail,
  ) {}

  @Get(PLANS_ROUTE)
  async list(@Res() res: Response): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await this.plans.listWithMatrix() });
    } catch (error) {
      fail(res, error, "Failed to list plans");
    }
  }

  @Get(PLANS_FOR_SALE_ROUTE)
  async listForSale(@Res() res: Response): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await this.plans.listForSale() });
    } catch (error) {
      fail(res, error, "Failed to list plans");
    }
  }

  @Post(PLANS_ROUTE)
  async create(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const parsed = createPlanSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      if (await this.refuseUndefinedFeatures(res, parsed.data.features ?? [])) return;
      const plan = await this.plans.create({ ...parsed.data, actorUserId: actor(req) });
      await this.audit({
        action: "CREATE",
        entityType: "SUBSCRIPTION_PLAN",
        entityId: plan.id,
        newData: { name: plan.name, monthlyPrice: plan.monthlyPrice, maxBuildings: plan.maxBuildings, version: 1 },
        description: `Created the plan ${plan.name}`,
        ...auditContext(req),
      });
      res.status(201).json({ success: true, data: plan });
    } catch (error) {
      fail(res, error, "Failed to create plan");
    }
  }

  @Get(FEATURES_ROUTE)
  async listFeatures(@Res() res: Response): Promise<void> {
    try {
      const { featureDefs } = await this.plans.listWithMatrix();
      res.status(200).json({ success: true, data: featureDefs });
    } catch (error) {
      fail(res, error, "Failed to list features");
    }
  }

  @Post(FEATURES_ROUTE)
  async createFeature(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const parsed = createFeatureDefSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      res.status(201).json({ success: true, data: await this.plans.upsertFeatureDefinition(parsed.data) });
    } catch (error) {
      fail(res, error, "Failed to create the feature");
    }
  }

  @Put(FEATURE_BY_KEY_ROUTE)
  async updateFeature(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const parsed = updateFeatureDefSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      const key = req.params.key;
      res.status(200).json({ success: true, data: await this.plans.upsertFeatureDefinition({ featureKey: key, label: parsed.data.label ?? key, sortOrder: parsed.data.sortOrder }) });
    } catch (error) {
      fail(res, error, "Failed to update the feature");
    }
  }

  @Delete(FEATURE_BY_KEY_ROUTE)
  async removeFeature(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await this.plans.removeFeatureDefinition(req.params.key) });
    } catch (error) {
      fail(res, error, "Failed to remove the feature");
    }
  }

  @Get(PLAN_BY_ID_ROUTE)
  async get(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await this.plans.get(req.params.id) });
    } catch (error) {
      fail(res, error, "Failed to fetch plan");
    }
  }

  /** The name, the order and the on-sale switch. A price does NOT come through here - see pricing. */
  @Put(PLAN_BY_ID_ROUTE)
  async update(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const parsed = updatePlanSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      res.status(200).json({ success: true, data: await this.plans.updateIdentity(req.params.id, parsed.data) });
    } catch (error) {
      fail(res, error, "Failed to update plan");
    }
  }

  /** A PRICE CHANGE, which is a new version and not an edit; no Company's membership moves. */
  @Put(PLAN_PRICING_ROUTE)
  async pricing(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const parsed = changePricingSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      const { plan, version } = await this.plans.changePricing(req.params.id, {
        ...parsed.data,
        effectiveFrom: parsed.data.effectiveFrom ? new Date(parsed.data.effectiveFrom) : null,
        actorUserId: actor(req),
      });
      const full = await this.plans.get(plan.id);
      await this.audit({
        action: "UPDATE",
        entityType: "SUBSCRIPTION_PLAN",
        entityId: plan.id,
        newData: { version: version.version, monthlyPrice: version.monthlyPrice, pricePerExtraBuilding: version.pricePerExtraBuilding, maxBuildings: version.maxBuildings, reason: version.reason },
        description: `Priced the plan ${plan.name} at version ${version.version}`,
        ...auditContext(req),
      });
      res.status(200).json({ success: true, data: { plan: full, version, companiesStillOnOlderPricing: full.companiesOnPlan } });
    } catch (error) {
      fail(res, error, "Failed to change the plan's pricing");
    }
  }

  @Post(PLAN_RETIRE_ROUTE)
  async retire(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const { plan, companiesKeepingIt } = await this.plans.retire(req.params.id);
      await this.audit({
        action: "UPDATE",
        entityType: "SUBSCRIPTION_PLAN",
        entityId: plan.id,
        newData: { retiredAt: plan.retiredAt, companiesKeepingIt },
        description: `Retired the plan ${plan.name}`,
        ...auditContext(req),
      });
      res.status(200).json({ success: true, data: { plan, companiesKeepingIt } });
    } catch (error) {
      fail(res, error, "Failed to retire the plan");
    }
  }

  @Post(PLAN_UNRETIRE_ROUTE)
  async unretire(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      res.status(200).json({ success: true, data: await this.plans.unretire(req.params.id) });
    } catch (error) {
      fail(res, error, "Failed to put the plan back on sale");
    }
  }

  @Put(PLAN_FEATURES_ROUTE)
  async replaceFeatures(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const parsed = bulkPlanFeaturesSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      if (await this.refuseUndefinedFeatures(res, parsed.data.features)) return;
      res.status(200).json({ success: true, data: await this.plans.replaceFeatures(req.params.id, parsed.data.features) });
    } catch (error) {
      fail(res, error, "Failed to set the plan's features");
    }
  }

  /** Moving one Company onto another version of its own plan, deliberately, with a reason. */
  @Put(MEMBERSHIP_VERSION_ROUTE)
  async moveVersion(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const parsed = movePlanVersionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }
      const row = await this.plans.moveVersion({ membershipId: req.params.membershipId, ...parsed.data });
      await this.audit({
        action: "UPDATE",
        entityType: "COMPANY_MEMBERSHIP",
        entityId: row.id,
        newData: { planVersionId: row.planVersionId, reason: parsed.data.reason },
        description: "Moved a company onto another version of its plan",
        ...auditContext(req),
      });
      res.status(200).json({ success: true, data: row });
    } catch (error) {
      fail(res, error, "Failed to move the company's plan version");
    }
  }

  /** Ruling 6 by analogy (FK): true when it answered the 400. */
  private async refuseUndefinedFeatures(res: Response, features: Array<{ featureKey: string }>): Promise<boolean> {
    const keys = features.map((f) => f.featureKey);
    if (!keys.length) return false;
    const defined = await this.plans.definedFeatureKeys(keys);
    const missing = [...new Set(keys.filter((k) => !defined.has(k)))];
    if (!missing.length) return false;
    res.status(400).json({ success: false, error: `No feature is defined with the key ${missing.join(", ")}`, code: "FEATURE_NOT_DEFINED" });
    return true;
  }
}

const actor = (req: GuardedRequest) => req.user?.id ?? null;
const auditContext = (req: GuardedRequest) => ({ userId: actor(req) ?? undefined, ipAddress: req.socket?.remoteAddress, userAgent: req.get?.("user-agent") });

function fail(res: Response, error: unknown, fallback: string): void {
  if (error instanceof PlanRuleError) {
    res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({ success: false, error: fallback });
}
