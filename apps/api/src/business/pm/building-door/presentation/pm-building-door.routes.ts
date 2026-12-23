/**
 * The paths NestJS serves for Property Management's building door, written ONCE (issue #110). The controller
 * registers them and the composition root (src/routes/nest/ported-routes.ts) puts the admin mount's legacy guard
 * chain - and the pm write gate the mount ran (src/routes/admin/index.ts: requirePmForWrites("/pm/buildings/:buildingId"))
 * - in front of exactly these paths, so a path cannot be served without its guards by being spelt twice.
 *
 * The two no-money routes of PmBuildingAttachment.Routes.ts left Express first (#110); ADR-060 moved the four that decide
 * which Units are billed, and that file is deleted.
 */
export const PM_BUILDING_ATTACHMENTS_ROUTE = "api/v1/admin/pm/buildings/:buildingId/attachments";

export const PM_BUILDING_OWNER_ROUTE = "api/v1/admin/pm/buildings/:buildingId/attachment/owner";

/** ADR-060 (src/routes/nest/binders/property.ts binds these four, behind the same guards and gate). */
export const PM_BUILDING_ATTACH_ROUTE = "api/v1/admin/pm/buildings/:buildingId/attachment";
export const PM_BUILDING_UNITS_ROUTE = "api/v1/admin/pm/buildings/:buildingId/attachment/units";
export const PM_BUILDING_END_ROUTE = "api/v1/admin/pm/buildings/:buildingId/attachment/end";
export const PM_BUILDING_START_ROUTE = "api/v1/admin/pm/buildings/:buildingId/attachment/start";
