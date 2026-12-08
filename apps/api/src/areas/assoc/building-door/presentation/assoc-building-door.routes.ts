/**
 * The paths NestJS serves for the association's building door, written ONCE (issue #110). The controller registers
 * them and the composition root (src/routes/nest/ported-routes.ts) puts the admin mount's legacy guard chain - and
 * the association Module switch the routers ran (requireModule("assoc"), Association.Routes.ts and
 * AssociationStatement.Routes.ts, both mounted at /associations) - in front of exactly these paths.
 *
 * Only the four no-money routes left Express. POST .../attachment and .../attachment/end write the Participation
 * Quota schedule and stay there until Phase 3 (RUN.md section 4, 8 Dec).
 */
export const ASSOC_BUILDING_ATTACHMENTS_ROUTE = "api/v1/admin/associations/buildings/:buildingId/attachments";

/** PATCH only: POST to the same path is the attach, which stays on Express. */
export const ASSOC_BUILDING_ATTACHMENT_ROUTE = "api/v1/admin/associations/buildings/:buildingId/attachment";

export const ASSOC_SHARED_PARTS_ROUTE = "api/v1/admin/associations/buildings/:buildingId/attachment/shared-parts";

export const ASSOC_COMMITTEE_ROUTE = "api/v1/admin/associations/buildings/:buildingId/attachment/committee";
