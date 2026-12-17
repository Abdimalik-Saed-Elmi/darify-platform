import type * as Plans from "@/services/subscription-plan.service";
import type * as Promos from "@/services/promo-code.service";

/**
 * THE PLATFORM CATALOGUE ON NESTJS (issue #204, P3 M25 - platform billing A): the plans a Company can be sold, their
 * versioned prices, their feature matrix, and the promo codes. The ports the controllers call, bound by the module to
 * the infrastructure.
 *
 * Wrap, do not rewrite: every method of these ports IS the service function PlansController and PromoCodesController
 * called (src/services/subscription-plan.service.ts, src/services/promo-code.service.ts) - the plan rules (a price is a
 * version, never an edit; retire, never delete), the transactions and the promo-code rules stay where they are. Only
 * what the owner ruled differently is new, and it is named where it is made:
 *   - ruling 6 (batch 2, 17 Dec): a promo value the PostgreSQL CHECK refuses (a percentage over 100) answers 400 on the
 *     new stack, nothing written (`promoCodes.find`, read by the controller to judge an edit);
 *   - ruling 6 by analogy (FK, taken on the recommendation 17 Dec): a plan's feature value naming no feature definition
 *     answers 400, nothing written (`plans.definedFeatureKeys`).
 * Ruling 8 (a deleted plan or promo-code name is reusable) needs no code: PostgreSQL's live-name indexes are partial
 * (subscription_plan_name_live_key, promo_code_code_live_key) and the services' checks read live rows only.
 */
export const PLAN_CATALOGUE = Symbol("PLAN_CATALOGUE");
export const PROMO_CODE_CATALOGUE = Symbol("PROMO_CODE_CATALOGUE");
export const CATALOGUE_AUDIT_TRAIL = Symbol("CATALOGUE_AUDIT_TRAIL");

export interface PlanCatalogue {
  listWithMatrix: typeof Plans.listPlansWithMatrix;
  listForSale: typeof Plans.listSellablePlans;
  get: typeof Plans.getPlan;
  create: typeof Plans.createPlan;
  updateIdentity: typeof Plans.updatePlanIdentity;
  changePricing: typeof Plans.changePlanPricing;
  moveVersion: typeof Plans.movePlanVersion;
  retire: typeof Plans.retirePlan;
  unretire: typeof Plans.unretirePlan;
  upsertFeatureDefinition: typeof Plans.upsertFeatureDefinition;
  removeFeatureDefinition: typeof Plans.removeFeatureDefinition;
  replaceFeatures: typeof Plans.bulkUpdatePlanFeatures;
  /** The keys among these that a feature definition has (deleted or not - the foreign key reads every row). */
  definedFeatureKeys(keys: string[]): Promise<Set<string>>;
}

export interface PromoCodeCatalogue {
  list: typeof Promos.listPromoCodes;
  create: typeof Promos.createPromoCode;
  update: typeof Promos.updatePromoCode;
  deactivate: typeof Promos.deactivatePromoCode;
  preview: typeof Promos.applyPromoDiscount;
  usages: typeof Promos.getPromoCodeUsages;
  /** The code's discount as stored, or null; a lookup that throws is answered null (the edit then fails as before). */
  find(id: string): Promise<{ discountType: string; discountValue: number } | null>;
}

/** createAuditLog, as the Express handlers called it: after the write, no transaction. */
export type CatalogueAuditTrail = (entry: {
  action: string;
  entityType: string;
  entityId?: string;
  newData?: unknown;
  description: string;
  userId?: string;
  ipAddress?: string;
  userAgent?: string;
}) => Promise<unknown>;

/** Ruling 6: the CHECK promo_code_discount_value_agrees_with_discount_type (0002): a percentage is 0..100. */
export const percentageTooLarge = (discountType: string | undefined, discountValue: number | undefined) =>
  discountType === "PERCENTAGE" && typeof discountValue === "number" && discountValue > 100;
export const PERCENTAGE_TOO_LARGE = "A percentage discount cannot be more than 100";
