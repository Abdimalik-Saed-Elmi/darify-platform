import { Injectable } from "@nestjs/common";
import prisma from "@/lib/prisma";
import { createAuditLog } from "@/lib/audit-log-writer";
import {
  bulkUpdatePlanFeatures,
  changePlanPricing,
  createPlan,
  getPlan,
  listPlansWithMatrix,
  listSellablePlans,
  movePlanVersion,
  removeFeatureDefinition,
  retirePlan,
  unretirePlan,
  updatePlanIdentity,
  upsertFeatureDefinition,
  PlanRuleError,
} from "@/services/subscription-plan.service";
import {
  applyPromoDiscount,
  createPromoCode,
  deactivatePromoCode,
  getPromoCodeUsages,
  listPromoCodes,
  updatePromoCode,
  PromoCodeError,
} from "@/services/promo-code.service";
import { CatalogueRuleError, type CatalogueAuditTrail, type PlanCatalogue, type PromoCodeCatalogue } from "../application/catalogue";

/**
 * The service function as it is, its rule error translated: a PlanRuleError keeps its status and code, a PromoCodeError
 * is the 400 with its code that PromoCodesController answered (ADR-057: presentation never reaches the services).
 */
const translated =
  <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
  async (...args: A): Promise<R> => {
    try {
      return await fn(...args);
    } catch (error) {
      if (error instanceof PlanRuleError) throw new CatalogueRuleError(error.message, error.statusCode, error.code);
      if (error instanceof PromoCodeError) throw new CatalogueRuleError(error.message, 400, error.code);
      throw error;
    }
  };

/** #204: the plan ports ARE the service functions PlansController called; one read is new (the FK ruling). */
@Injectable()
export class ServicePlanCatalogue implements PlanCatalogue {
  listWithMatrix = translated(listPlansWithMatrix);
  listForSale = translated(listSellablePlans);
  get = translated(getPlan);
  create = translated(createPlan);
  updateIdentity = translated(updatePlanIdentity);
  changePricing = translated(changePlanPricing);
  moveVersion = translated(movePlanVersion);
  retire = translated(retirePlan);
  unretire = translated(unretirePlan);
  upsertFeatureDefinition = translated(upsertFeatureDefinition);
  removeFeatureDefinition = translated(removeFeatureDefinition);
  replaceFeatures = translated(bulkUpdatePlanFeatures);

  async definedFeatureKeys(keys: string[]): Promise<Set<string>> {
    if (!keys.length) return new Set();
    const rows = await prisma.subscriptionFeatureDefinition.findMany({ where: { featureKey: { in: [...new Set(keys)] } }, select: { featureKey: true } });
    return new Set(rows.map((r: { featureKey: string }) => r.featureKey));
  }
}

/** #204: the promo-code ports ARE the service functions PromoCodesController called; `find` is new (ruling 6). */
@Injectable()
export class ServicePromoCodeCatalogue implements PromoCodeCatalogue {
  list = translated(listPromoCodes);
  create = translated(createPromoCode);
  update = translated(updatePromoCode);
  deactivate = translated(deactivatePromoCode);
  preview = translated(applyPromoDiscount);
  usages = translated(getPromoCodeUsages);

  async find(id: string): Promise<{ discountType: string; discountValue: number } | null> {
    try {
      return await prisma.promoCode.findUnique({ where: { id }, select: { discountType: true, discountValue: true } });
    } catch {
      return null;
    }
  }
}

/** The audit writer the handlers called. */
export const auditLogCatalogueTrail: CatalogueAuditTrail = (entry) => createAuditLog(entry);
