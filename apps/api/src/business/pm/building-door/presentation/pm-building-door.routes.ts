/**
 * The paths NestJS serves for Property Management's building door, written ONCE (issue #110). The controller
 * registers them and the composition root (src/routes/nest/ported-routes.ts) puts the admin mount's legacy guard
 * chain - and the pm write gate the mount ran (src/routes/admin/index.ts: requirePmForWrites("/pm/buildings/:buildingId"))
 * - in front of exactly these paths, so a path cannot be served without its guards by being spelt twice.
 *
 * Only the two no-money routes of PmBuildingAttachment.Routes.ts left Express. POST .../attachment, .../units, .../end
 * and .../start decide which Units are billed and stay there until Phase 3 (RUN.md section 4, 8 Dec).
 */
export const PM_BUILDING_ATTACHMENTS_ROUTE = "api/v1/admin/pm/buildings/:buildingId/attachments";

export const PM_BUILDING_OWNER_ROUTE = "api/v1/admin/pm/buildings/:buildingId/attachment/owner";
