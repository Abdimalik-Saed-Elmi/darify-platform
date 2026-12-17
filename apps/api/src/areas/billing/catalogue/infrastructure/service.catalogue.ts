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
} from "@/services/subscription-plan.service";
import {
  applyPromoDiscount,
  createPromoCode,
  deactivatePromoCode,
  getPromoCodeUsages,
  listPromoCodes,
  updatePromoCode,
} from "@/services/promo-code.service";
import type { CatalogueAuditTrail, PlanCatalogue, PromoCodeCatalogue } from "../application/catalogue";

/** #204: the plan ports ARE the service functions PlansController called; one read is new (the FK ruling). */
@Injectable()
export class ServicePlanCatalogue implements PlanCatalogue {
  listWithMatrix = listPlansWithMatrix;
  listForSale = listSellablePlans;
  get = getPlan;
  create = createPlan;
  updateIdentity = updatePlanIdentity;
  changePricing = changePlanPricing;
  moveVersion = movePlanVersion;
  retire = retirePlan;
  unretire = unretirePlan;
  upsertFeatureDefinition = upsertFeatureDefinition;
  removeFeatureDefinition = removeFeatureDefinition;
  replaceFeatures = bulkUpdatePlanFeatures;

  async definedFeatureKeys(keys: string[]): Promise<Set<string>> {
    if (!keys.length) return new Set();
    const rows = await prisma.subscriptionFeatureDefinition.findMany({ where: { featureKey: { in: [...new Set(keys)] } }, select: { featureKey: true } });
    return new Set(rows.map((r: { featureKey: string }) => r.featureKey));
  }
}

/** #204: the promo-code ports ARE the service functions PromoCodesController called; `find` is new (ruling 6). */
@Injectable()
export class ServicePromoCodeCatalogue implements PromoCodeCatalogue {
  list = listPromoCodes;
  create = createPromoCode;
  update = updatePromoCode;
  deactivate = deactivatePromoCode;
  preview = applyPromoDiscount;
  usages = getPromoCodeUsages;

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
