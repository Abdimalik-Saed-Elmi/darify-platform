/**
 * The paths NestJS serves for the company overrides, written ONCE (issue #153). The controller registers them and
 * the composition root (src/routes/nest/ported-routes.ts) puts the global mount's legacy guard chain - authenticate,
 * authorize(GLOBAL_ADMIN) (src/routes/global/index.ts) - in front of exactly these paths.
 *
 * They were one Express router (src/routes/global/overridesRoutes.ts at the pinned ref) mounted at /global/selling.
 * All four left together, so no twin stays live on Express.
 */
export const COMPANY_OVERRIDES_ROUTE = "api/v1/global/selling/:companyId/overrides";
export const COMPANY_BILLING_ROUTE = "api/v1/global/selling/:companyId/billing";
export const COMPANY_OVERRIDE_REVOKE_ROUTE = "api/v1/global/selling/overrides/:overrideId/revoke";
