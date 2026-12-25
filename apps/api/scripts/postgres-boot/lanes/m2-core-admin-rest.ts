/*
 * THE HARNESS LANE `m2-core-admin-rest` (#121): everything of m2-core-admin that is not the module.
 *
 * #121 split the MIXED lane `m2-core-admin` of lane-mounts.ts (c7af2230) in two: `m2-core-admin-module` mounts the
 * buildings/core module's routers and nothing else, `m2-core-admin-rest` mounts the rest. Each half is
 * that block's mounts, VERBATIM, in that block's order, behind that block's portal middleware; the
 * union of the two route tables is the old lane's table (scripts/p2/lane-split/evidence/split-proof.json). The
 * comparator lane of the same name (scripts/ab-comparator/lanes.ts) compares exactly this half.
 */
import type { Express } from "express";

/*
 * #163: the two maintenance-request reads of /admin/buildings/:buildingId this lane compares are served by NestJS
 * (src/business/pm/maintenance, through src/routes/nest/ported-routes.ts); their Express router
 * (BuildingMaintenance.Routes.ts) is deleted. serve-aggregate.ts adds these claims to the route table (ported-claims.ts).
 */
export const ported = [
  "GET /api/v1/admin/buildings/:buildingId/maintenance-requests",
  "GET /api/v1/admin/buildings/:buildingId/maintenance-requests/:maintenanceId",
  // #189: the Units of Measure read (UnitsOfMeasure.Routes.ts is deleted).
  "GET /api/v1/admin/units-of-measure",
  // ADR-060: pm's reads under a Unit (src/routes/nest/binders/property.ts).
  "GET /api/v1/admin/units/:unitId/leases",
  "GET /api/v1/admin/units/:unitId/reservations",
  "GET /api/v1/admin/units/:unitId/reservations/links",
  "GET /api/v1/admin/units/:unitId/assignment",
  "GET /api/v1/admin/units/:unitId/fee-settings",
  // ADR-060: the reads of Owners (src/routes/nest/binders/owners.ts; Owner.Routes.ts is deleted).
  "GET /api/v1/admin/owners",
  "GET /api/v1/admin/owners/:ownerId/ledger",
  "GET /api/v1/admin/owners/:ownerId/summary",
  "GET /api/v1/admin/owners/:ownerId/units",
  "GET /api/v1/admin/owners/:ownerId",
  // ADR-060: the reads of platform staff's Companies (src/platform/companies).
  "GET /api/v1/global/company/timezones",
  "GET /api/v1/global/company/get",
  "GET /api/v1/global/company/get-by-id/:id",
  "GET /api/v1/global/company/report/:id",
  "GET /api/v1/global/company/analytics/:id",
  "GET /api/v1/global/company/analytics",
  "GET /api/v1/global/company/branches/:id",
  // ADR-060: the reads of what the platform bills a Company (src/platform/billing/company-billing).
  "GET /api/v1/global/companies/billing",
  "GET /api/v1/global/companies/billing/settings",
  "GET /api/v1/global/companies/:id/memberships",
] as const;

export function mount(_app: Express): void {
  /*
   * M2 lane `m2-core-admin`, PORTED BY TICKET 66 from origin/m2-core-admin-retake-0735 (6002c6a3): each
   * router mounted DIRECTLY on the app, with no portal-level middleware (only `authenticate` is
   * replaced, by the header middleware every lane uses). Paths: routes/admin/index.ts:148-219 and
   * routes/global/index.ts:56-67.
   *
   * #163: buildingMaintenanceRoutes (pm's maintenance router) is deleted; its reads are NestJS's (`ported`).
   */
  // ADR-060: /units/:unitId/leases, /reservations, /assignment and /fee-settings are served by NestJS; see `ported`.

  // ADR-060: /owners is served by NestJS; see `ported`.
  // #189: /units-of-measure is served by NestJS; see `ported`.

  // #163: /buildings/:buildingId/maintenance-requests is served by NestJS; see `ported`.

  // ADR-060: /global/companies is served by NestJS; see `ported`.

  // ADR-060: /global/company is served by NestJS; see `ported`.
}
