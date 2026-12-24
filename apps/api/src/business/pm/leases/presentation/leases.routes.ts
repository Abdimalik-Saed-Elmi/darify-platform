/**
 * The paths NestJS serves for pm's Leases, written ONCE (ADR-060). The controller registers them and the composition root
 * (src/routes/nest/binders/property.ts) puts each mount's legacy guard chain in front of exactly these paths:
 *
 *   /admin/units/:unitId/leases      the admin mount's guards, then requirePmForWrites("/units/:unitId/leases")
 *   /admin/tenants/:tenantId/leases  the admin mount's guards, then requirePmForWrites("/tenants/:tenantId/leases")
 *   /manager/... (both)              the manager mount's guards (requireManagerScope included), no gate
 *
 * and (src/routes/nest/binders/reservations.ts) the same guards in front of /lease-tenants/:leaseTenantId, whose admin gate is
 * requirePmForWrites("/lease-tenants").
 *
 * and (src/routes/nest/binders/leases.ts) the same guards in front of the reads of /leases and of /rent-schedules/:scheduleId,
 * each behind the gate of the admin mount it came through.
 *
 * (LeaseUnderUnit.Routes.ts, LeaseUnderTenant.Routes.ts, LeaseTenant.Routes.ts, Lease.Routes.ts, LeaseDocuments.Routes.ts and
 * RentSchedule.Routes.ts.) The saves of /leases are still on Express.
 */
const on = <P extends string>(rest: P) => ({ admin: `api/v1/admin${rest}`, manager: `api/v1/manager${rest}` }) as const;

export const UNIT_LEASES_ROUTES = on("/units/:unitId/leases");
export const TENANT_LEASES_ROUTES = on("/tenants/:tenantId/leases");
export const LEASE_TENANT_BY_ID_ROUTES = on("/lease-tenants/:leaseTenantId");
export const LEASES_ROUTES = on("/leases");
export const LEASE_BY_ID_ROUTES = on("/leases/:leaseId");
export const LEASE_TENANTS_ROUTES = on("/leases/:leaseId/lease-tenants");
export const LEASE_SCHEDULES_ROUTES = on("/leases/:leaseId/schedules");
export const LEASE_DOCUMENTS_ROUTES = on("/leases/:leaseId/documents");
export const RENT_SCHEDULE_BY_ID_ROUTES = on("/rent-schedules/:scheduleId");
