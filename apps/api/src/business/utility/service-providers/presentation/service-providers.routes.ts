/** The paths NestJS serves for this module, written ONCE (ADR-060): src/routes/admin/utility/UtilityCompany.Routes.ts's, on its one mount. src/routes/nest/binders/utility.ts guards them. */
const BASE = "api/v1/admin/utility-companies";

export const SERVICE_PROVIDERS_ROUTE = BASE;
export const ASSIGNABLE_USERS_ROUTE = `${BASE}/assignable-users`;
export const SERVICE_PROVIDER_ROUTE = `${BASE}/:utilityCompanyId`;
export const SERVICE_PROVIDER_USERS_ROUTE = `${BASE}/:utilityCompanyId/users`;
export const SERVICE_PROVIDER_USER_ROUTE = `${BASE}/:utilityCompanyId/users/:userId`;
