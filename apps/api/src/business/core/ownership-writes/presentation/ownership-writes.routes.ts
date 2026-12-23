/**
 * The paths NestJS serves for core's Ownership writes and the unit handover, written ONCE (issue #207, P3 M05). The
 * controller registers them and the composition root (src/routes/nest/binders/ownership.ts) puts each mount's legacy
 * guard chain in front of exactly these paths, so a path cannot be served without its guards by being spelt twice:
 *
 *   /admin/units/:unitId/ownerships (POST)          the admin mount's guards (src/routes/admin/index.ts: no write gate,
 *   /admin/ownerships/:ownershipId (PUT, DELETE)    Ownership is a core model)
 *   /admin/units/:unitId/handover (POST)            the admin mount's guards, then the handover's Module switch on the
 *                                                   body's `to` (requireModulesFrom(handoverModules), as its router ran)
 *   /manager/... (the first three)                  the manager mount's guards (requireManagerScope included)
 *
 * (OwnershipUnderUnit.Routes.ts, OwnershipById.Routes.ts and UnitHandover.Routes.ts before #207.) ADR-060 moved the two
 * reads beside them: GET /units/:unitId/ownerships on both mounts and GET /units/:unitId/history on the admin mount,
 * each behind its mount's guards alone (src/routes/nest/binders/property.ts).
 */
export const UNIT_OWNERSHIPS_ROUTES = {
  admin: "api/v1/admin/units/:unitId/ownerships",
  manager: "api/v1/manager/units/:unitId/ownerships",
} as const;

export const OWNERSHIP_BY_ID_ROUTES = {
  admin: "api/v1/admin/ownerships/:ownershipId",
  manager: "api/v1/manager/ownerships/:ownershipId",
} as const;

/** Admin only: the manager mount never had a handover. */
export const UNIT_HANDOVER_ROUTE = "api/v1/admin/units/:unitId/handover";

/** Admin only, as the handover. */
export const UNIT_HISTORY_ROUTE = "api/v1/admin/units/:unitId/history";
