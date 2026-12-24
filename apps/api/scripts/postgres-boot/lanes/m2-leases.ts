/*
 * THE HARNESS LANE `m2-leases` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import type { Express } from "express";

/** ADR-060: the ten lease reads of the admin and the manager mount, served by NestJS (src/routes/nest/binders/leases.ts). */
export const ported = [
  "GET /api/v1/admin/leases",
  "GET /api/v1/admin/leases/:leaseId",
  "GET /api/v1/admin/leases/:leaseId/lease-tenants",
  "GET /api/v1/admin/leases/:leaseId/schedules",
  "GET /api/v1/admin/leases/:leaseId/documents",
  "GET /api/v1/manager/leases",
  "GET /api/v1/manager/leases/:leaseId",
  "GET /api/v1/manager/leases/:leaseId/lease-tenants",
  "GET /api/v1/manager/leases/:leaseId/schedules",
  "GET /api/v1/manager/leases/:leaseId/documents",
  // ADR-060: the Tenant's portal (src/routes/nest/binders/tenant-portal.ts).
  "GET /api/v1/tenant/leases",
  "GET /api/v1/tenant/leases/:leaseId",
  "GET /api/v1/tenant/leases/:leaseId/schedules",
  "GET /api/v1/tenant/leases/:leaseId/payments",
] as const;

export function mount(_app: Express): void {
  /*
   * M2 lane `m2-leases`: the 14 read routes of admin/leases, manager/leases and tenant/leases.
   * Every one of them is served by NestJS, so this lane mounts nothing; see `ported`.
   */
}
