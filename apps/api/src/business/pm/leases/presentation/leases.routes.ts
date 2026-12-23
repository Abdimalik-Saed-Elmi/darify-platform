/**
 * The paths NestJS serves for pm's Leases, written ONCE (ADR-060). The controller registers them and the composition root
 * (src/routes/nest/binders/property.ts) puts each mount's legacy guard chain in front of exactly these paths:
 *
 *   /admin/units/:unitId/leases      the admin mount's guards, then requirePmForWrites("/units/:unitId/leases")
 *   /admin/tenants/:tenantId/leases  the admin mount's guards, then requirePmForWrites("/tenants/:tenantId/leases")
 *   /manager/... (both)              the manager mount's guards (requireManagerScope included), no gate
 *
 * (LeaseUnderUnit.Routes.ts and LeaseUnderTenant.Routes.ts.) /leases itself is still Lease.Routes.ts's, on Express.
 */
const on = <P extends string>(rest: P) => ({ admin: `api/v1/admin${rest}`, manager: `api/v1/manager${rest}` }) as const;

export const UNIT_LEASES_ROUTES = on("/units/:unitId/leases");
export const TENANT_LEASES_ROUTES = on("/tenants/:tenantId/leases");
