/*
 * M2 lane `m2-core-admin` - TICKET 66's resolve-id RULES, apart from lane-m2-core-admin.ts's RULES (the
 * branch's, byte-for-byte). These routes answered 404/400 on PostgreSQL when the lane was taken (the
 * hand-written ObjectId regex, cause B, repaired by ticket 54), so their ids never reached a comparison.
 * DERIVED by scripts/m2/derive-resolve-id-rules.mjs from the port's first-contact report
 * (docs/docs/findings/M2-core-admin-port66-1202/first-contact/comparator-report-run1.json): a
 * (route, pointer) is kept only when EVERY PostgreSQL value resolved through legacy_id to the MongoDB
 * side's value in one model.
 */
import type { NormalisationRule } from "./normalisation";

export const CORE_ADMIN_PORT66_RULES: NormalisationRule[] = [
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/businesses", pointer: "/data/building/id", model: "Building", reason: "4 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/businesses", pointer: "/data/businesses/[]/periods/[]/id", model: "PmBuildingAttachment", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the PmBuildingAttachment row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/businesses", pointer: "/data/businesses/[]/periods/[]/ownerPersonId", model: "Person", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/businesses", pointer: "/data/businesses/[]/periods/[]/unitIds/[]", model: "Unit", reason: "22 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/report", pointer: "/data/branch/id", model: "Building", reason: "4 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/buildings/:buildingId/report", pointer: "/data/building/id", model: "Building", reason: "4 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/units-of-measure", pointer: "/data/[]/companyId", model: "Company", reason: "10 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/units-of-measure", pointer: "/data/[]/id", model: "UnitOfMeasure", reason: "10 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UnitOfMeasure row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/reservations/links", pointer: "/data/[]/companyId", model: "Company", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/reservations/links", pointer: "/data/[]/createdById", model: "User", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/reservations/links", pointer: "/data/[]/id", model: "ReservationLink", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the ReservationLink row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/reservations/links", pointer: "/data/[]/personId", model: "Person", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/units/:unitId/reservations/links", pointer: "/data/[]/unitId", model: "Unit", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  /*
   * NOT DERIVED - COPIED: M1c's own rule for this route and pointer (normalisation.ts, R_BUILDING /data/units),
   * which the branch's core-admin RULES never carried. The building read's `units` include selects only `id`
   * with NO orderBy (BuildingController.ts:378), so its order was never promised; PostgreSQL returned it
   * in a different physical order on two from-nothing loads of byte-identical data (pass-a-order-flake:
   * 12 positional id differences, 0 on first contact). Sorted by RESOLVED identity, so a wrong member is
   * still a difference; no order is reported because none was ever part of the answer.
   */
  { kind: "sort-array", route: "/api/v1/admin/buildings/:buildingId", pointer: "/data/units", by: "id", reason: "No orderBy in the include (BuildingController.ts:378), as M1c's own rule for this route says." },
];
