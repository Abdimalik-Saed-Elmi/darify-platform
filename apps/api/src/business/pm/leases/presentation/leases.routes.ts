/**
 * The paths NestJS serves for pm's Leases, written ONCE (ADR-060). The controller registers them and the composition root
 * (src/routes/nest/binders/property.ts) puts each mount's legacy guard chain in front of exactly these paths:
 *
 *   /admin/units/:unitId/leases      the admin mount's guards, then requirePmForWrites("/units/:unitId/leases")
 *   /admin/tenants/:tenantId/leases  the admin mount's guards, then requirePmForWrites("/tenants/:tenantId/leases")
 *   /manager/... (both)              the manager mount's guards (requireManagerScope included), then the same gates
 *
 * and (src/routes/nest/binders/reservations.ts) the same guards in front of /lease-tenants/:leaseTenantId, whose gate is
 * requirePmForWrites("/lease-tenants").
 *
 * and (src/routes/nest/binders/leases.ts) the same guards in front of /leases and /rent-schedules/:scheduleId, each behind the
 * gate of the mount it came through.
 *
 * (LeaseUnderUnit.Routes.ts, LeaseUnderTenant.Routes.ts, LeaseTenant.Routes.ts, Lease.Routes.ts, LeaseDocuments.Routes.ts and
 * RentSchedule.Routes.ts.)
 */
const on = <P extends string>(rest: P) => ({ admin: `api/v1/admin${rest}`, manager: `api/v1/manager${rest}` }) as const;

export const UNIT_LEASES_ROUTES = on("/units/:unitId/leases");
export const TENANT_LEASES_ROUTES = on("/tenants/:tenantId/leases");
export const LEASE_TENANT_BY_ID_ROUTES = on("/lease-tenants/:leaseTenantId");
export const LEASES_ROUTES = on("/leases");
export const LEASE_BY_ID_ROUTES = on("/leases/:leaseId");
export const LEASES_SWAP_UNITS_ROUTES = on("/leases/swap-units");
export const LEASE_UNIT_ROUTES = on("/leases/:leaseId/unit");
export const LEASE_TERMINATE_ROUTES = on("/leases/:leaseId/terminate");
export const LEASE_ARCHIVE_ROUTES = on("/leases/:leaseId/archive");
export const LEASE_UNARCHIVE_ROUTES = on("/leases/:leaseId/unarchive");
export const LEASE_TENANTS_ROUTES = on("/leases/:leaseId/lease-tenants");
export const LEASE_SCHEDULES_ROUTES = on("/leases/:leaseId/schedules");
export const LEASE_SCHEDULES_REGENERATE_ROUTES = on("/leases/:leaseId/schedules/regenerate");
export const LEASE_DOCUMENTS_ROUTES = on("/leases/:leaseId/documents");
export const RENT_SCHEDULE_BY_ID_ROUTES = on("/rent-schedules/:scheduleId");
