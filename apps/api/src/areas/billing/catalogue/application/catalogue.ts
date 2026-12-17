
/**
 * THE PLATFORM CATALOGUE ON NESTJS (issue #204, P3 M25 - platform billing A): the plans a Company can be sold, their
 * versioned prices, their feature matrix, and the promo codes. The ports the controllers call, bound by the module to
 * the infrastructure.
 *
 * Wrap, do not rewrite: every method of these ports is the service function PlansController and PromoCodesController
 * called (src/services/subscription-plan.service.ts, src/services/promo-code.service.ts) - the plan rules (a price is a
 * version, never an edit; retire, never delete), the transactions and the promo-code rules stay where they are; the
 * infrastructure only translates their rule errors into CatalogueRuleError (ADR-057). Only
 * what the owner ruled differently is new, and it is named where it is made:
 *   - ruling 6 (batch 2, 17 Dec): a promo value the PostgreSQL CHECK refuses (a percentage over 100) answers 400 on the
 *     new stack, nothing written (`PromoCodeCatalogue.find`, read by the controller to judge an edit);
 *   - ruling 6 by analogy (FK, taken on the recommendation 17 Dec): a plan's feature value naming no feature definition
 *     answers 400, nothing written (`PlanCatalogue.definedFeatureKeys`).
 * Ruling 8 (a deleted plan or promo-code name is reusable) needs no code here: PostgreSQL's live-name indexes are partial
 * (subscription_plan_name_live_key, promo_code_code_live_key). The services' own checks are not all live-only:
 * createPromoCode looks the code up with findUnique({ code }), which, once a deleted and a live row share a code, may
 * return either - a create of a live code is still refused (the service sees it, or the partial index does), but the
 * lookup by code is ambiguous and M26 (the payment path) must not rely on it.
 */
export const PLAN_CATALOGUE = Symbol("PLAN_CATALOGUE");
export const PROMO_CODE_CATALOGUE = Symbol("PROMO_CODE_CATALOGUE");
export const CATALOGUE_AUDIT_TRAIL = Symbol("CATALOGUE_AUDIT_TRAIL");

/**
 * A plan or promo-code rule refused the write (the services' PlanRuleError and PromoCodeError, translated by the
 * infrastructure so that neither this layer nor presentation reaches the services - ADR-057). The controllers answer
 * it as Express answered the service's own error: its status, its message, its code.
 */
export class CatalogueRuleError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "CatalogueRuleError";
  }
}

/** The fields of a written plan the controllers read for the audit row; the rest is answered as the service gave it. */
type PlanRow = { id: string; name: string; monthlyPrice?: unknown; maxBuildings?: unknown; retiredAt?: unknown };
type PlanVersionRow = { version: number; monthlyPrice: unknown; pricePerExtraBuilding: unknown; maxBuildings: unknown; reason: unknown };

/**
 * Each method is the service function of the same row in infrastructure/service.catalogue.ts (its input is the parsed
 * body, as Express passed it); the results name only what a controller reads.
 */
export interface PlanCatalogue {
  listWithMatrix(): Promise<{ featureDefs: unknown }>;
  listForSale(): Promise<unknown>;
  get(id: string): Promise<{ companiesOnPlan: unknown }>;
  create(input: object): Promise<PlanRow>;
  updateIdentity(id: string, input: object): Promise<unknown>;
  changePricing(id: string, input: object): Promise<{ plan: PlanRow; version: PlanVersionRow }>;
  moveVersion(input: object): Promise<{ id: string; planVersionId: unknown }>;
  retire(id: string): Promise<{ plan: PlanRow; companiesKeepingIt: unknown }>;
  unretire(id: string): Promise<unknown>;
  upsertFeatureDefinition(input: object): Promise<unknown>;
  removeFeatureDefinition(featureKey: string): Promise<unknown>;
  replaceFeatures(planId: string, features: object[]): Promise<unknown>;
  /** The keys among these that a feature definition has (deleted or not - the foreign key reads every row). */
  definedFeatureKeys(keys: string[]): Promise<Set<string>>;
}

export interface PromoCodeCatalogue {
  list(): Promise<unknown>;
  create(input: object): Promise<unknown>;
  update(id: string, input: object): Promise<unknown>;
  deactivate(id: string): Promise<unknown>;
  preview(input: { promoCodeId: string; companyId: string; amount: number }): Promise<unknown>;
  usages(promoCodeId: string): Promise<unknown>;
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
