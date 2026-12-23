/**
 * The paths NestJS serves for the platform catalogue (#204), written ONCE. The controllers register them and the
 * composition root's binder (src/routes/nest/binders/platform-catalogue.ts) puts the global mount's legacy chain -
 * authenticate, authorize(GLOBAL_ADMIN) (src/routes/global/index.ts) - in front of exactly these paths.
 *
 * They were two Express routers mounted on /global: plansRoutes.ts at /plans and promoCodesRoutes.ts at
 * /promo-codes. Every route of both left together, so no twin stays live on Express; a method neither router had
 * (DELETE /plans/:id, say) still falls through to the legacy 404.
 */
const G = "api/v1/global";
export const PLANS_ROUTE = `${G}/plans`;
export const PLANS_FOR_SALE_ROUTE = `${G}/plans/for-sale`;
export const FEATURES_ROUTE = `${G}/plans/features`;
export const FEATURE_BY_KEY_ROUTE = `${G}/plans/features/:key`;
export const PLAN_BY_ID_ROUTE = `${G}/plans/:id`;
export const PLAN_PRICING_ROUTE = `${G}/plans/:id/pricing`;
export const PLAN_RETIRE_ROUTE = `${G}/plans/:id/retire`;
export const PLAN_UNRETIRE_ROUTE = `${G}/plans/:id/unretire`;
export const PLAN_FEATURES_ROUTE = `${G}/plans/:id/features`;
export const MEMBERSHIP_VERSION_ROUTE = `${G}/plans/memberships/:membershipId/version`;
export const PROMO_CODES_ROUTE = `${G}/promo-codes`;
export const PROMO_CODE_BY_ID_ROUTE = `${G}/promo-codes/:id`;
export const PROMO_CODE_APPLY_ROUTE = `${G}/promo-codes/:id/apply`;
export const PROMO_CODE_USAGES_ROUTE = `${G}/promo-codes/:id/usages`;
