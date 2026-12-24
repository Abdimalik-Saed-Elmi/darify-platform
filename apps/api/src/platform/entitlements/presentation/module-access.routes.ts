/**
 * The paths NestJS serves for a Company administrator's module access (layer 2), written ONCE (ADR-060), admin mount only.
 * There is deliberately no path here that writes an Entitlement: that is platform staff's (ADR-027; R7-SW-1).
 * src/routes/nest/binders/module-access.ts puts the admin mount's guards in front of exactly these paths.
 */
export const MODULE_ACCESS_ROUTE = "api/v1/admin/module-access";
export const USER_MODULE_ACCESS_ROUTE = "api/v1/admin/module-access/users/:userId/:capability";
