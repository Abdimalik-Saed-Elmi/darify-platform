/*
 * THE HARNESS LANE `m2-utility-billing` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import type { Express } from "express";

/** ADR-060: served by NestJS (src/routes/nest/binders/reports.ts). */
export const ported = [
  "GET /api/v1/utility/dashboard",
  // ADR-060: the Tenant's portal (src/routes/nest/binders/tenant-portal.ts).
  "GET /api/v1/tenant/utility-bills",
  "GET /api/v1/tenant/utility-bills/:billId",
  // ADR-060: the Service Providers, the Bulk Bills and the utility portal (src/routes/nest/binders/utility.ts).
  "GET /api/v1/admin/utility-companies",
  "GET /api/v1/admin/utility-companies/assignable-users",
  "GET /api/v1/admin/utility-companies/:utilityCompanyId",
  "GET /api/v1/admin/utility-companies/:utilityCompanyId/users",
  "GET /api/v1/admin/bulk-utility-bills/context",
  "GET /api/v1/admin/bulk-utility-bills",
  "GET /api/v1/admin/bulk-utility-bills/:billId",
  "GET /api/v1/utility/property/buildings",
  "GET /api/v1/utility/bills",
  "GET /api/v1/utility/bills/:billId",
  "GET /api/v1/utility/bills/:billId/send-context",
  "GET /api/v1/utility/bills/:billId/reminder-context",
] as const;

/**
 * M2 lane `m2-utility-billing` (ticket 47): the 15 read routes of utility/bills, admin/utility-companies,
 * admin/bulk-utility-bills, tenant/utility-bills, utility/dashboard and utility/property. NestJS serves every one of them
 * now; see `ported`. Nothing is left for the harness to mount.
 */
export function mount(_app: Express): void {}
