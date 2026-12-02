/*
 * M2 lane `m2-auth-audit` (ticket 52): the normalisation rules. Each `resolve-id` rule is DERIVED by
 * scripts/m2/derive-resolve-id-rules.mjs from a comparator report (an id compares equal only when the
 * PostgreSQL row's legacy_id IS the MongoDB id), never written by guess.
 */
import type { NormalisationRule } from "./normalisation";

export const AUTH_AUDIT_RULES: NormalisationRule[] = [
  { kind: "resolve-id", route: "/api/v1/admin/audit-logs", pointer: "/data/[]/companyId", model: "Company", reason: "71 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/audit-logs", pointer: "/data/[]/id", model: "AuditLog", reason: "71 id(s) on this route; every PostgreSQL value resolves through legacy_id to the AuditLog row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/audit-logs", pointer: "/data/[]/userId", model: "User", reason: "68 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/auth/check", pointer: "/userId", model: "User", reason: "14 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/auth/profile", pointer: "/data/user/buildingIds/[]", model: "Building", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/auth/profile", pointer: "/data/user/company/id", model: "Company", reason: "13 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/auth/profile", pointer: "/data/user/companyId", model: "Company", reason: "13 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/auth/profile", pointer: "/data/user/id", model: "User", reason: "14 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/global/audit-logs/:id", pointer: "/data/companyId", model: "Company", reason: "19 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/global/audit-logs/:id", pointer: "/data/id", model: "AuditLog", reason: "60 id(s) on this route; every PostgreSQL value resolves through legacy_id to the AuditLog row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/global/audit-logs/:id", pointer: "/data/userId", model: "User", reason: "25 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/global/audit-logs/entity/:entityType/:entityId", pointer: "/data/[]/companyId", model: "Company", reason: "19 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/global/audit-logs/entity/:entityType/:entityId", pointer: "/data/[]/id", model: "AuditLog", reason: "48 id(s) on this route; every PostgreSQL value resolves through legacy_id to the AuditLog row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/global/audit-logs/entity/:entityType/:entityId", pointer: "/data/[]/userId", model: "User", reason: "25 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/global/audit-logs/stats", pointer: "/data/topUsers/[]/userId", model: "User", reason: "4 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/global/audit-logs/user/:userId", pointer: "/data/[]/companyId", model: "Company", reason: "18 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/global/audit-logs/user/:userId", pointer: "/data/[]/id", model: "AuditLog", reason: "25 id(s) on this route; every PostgreSQL value resolves through legacy_id to the AuditLog row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/global/audit-logs/user/:userId", pointer: "/data/[]/userId", model: "User", reason: "25 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  // ---- GET /api/v1/auth/profile: a manager's buildingIds, IN CREATION ORDER (ticket 58) ----------
  { kind: "sort-array", route: "/api/v1/auth/profile", pointer: "/data/user/buildingIds", by: "id", reportOrder: true, reason: "TICKET 58: resolveStaffBuildingIdsForUser (src/utils/staff-assignment.ts) now orders by [createdAt asc, id asc], so the ORDER of buildingIds is part of the answer - and the web session takes buildingIds[0] as the manager's default building (AuthOptions.ts:368-369). Members are compared by RESOLVED id after the sort, and reportOrder reports the order itself: a PostgreSQL default building that differs from MongoDB's is a difference. Before ticket 58 this read had no orderBy and PostgreSQL answered hassan.manager's two buildings in either order within one database (M2-auth-audit-1202/buildingids-flake; 55 vs 5 in 60 reads on a fresh core-manager build), so this rule sorted without reporting order; MongoDB answered creation order 12 of 12." },
  // ---- GET /api/v1/global/audit-logs: the list's own ids, and its order -----------------------
  { kind: "resolve-id", route: "/api/v1/global/audit-logs", pointer: "/data/[]/id", model: "AuditLog", reason: "The AuditLog's own id on the list. Not derivable by derive-resolve-id-rules.mjs while the sorted requests' rows were misaligned; with the list sorted by resolved id below, every PostgreSQL value resolves through legacy_id to the row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/global/audit-logs", pointer: "/data/[]/userId", model: "User", reason: "The opaque User id carried by the audit row, translated by the loader (auth-audit-opaque-ids.json); resolves through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/global/audit-logs", pointer: "/data/[]/companyId", model: "Company", reason: "The opaque Company id carried by the audit row, translated by the loader; resolves through legacy_id." },
  { kind: "sort-array", route: "/api/v1/global/audit-logs", pointer: "/data", by: "id", reportOrder: true, reason: "orderBy is ONE key (sortBy, default timestamp) and rows that tie on it have no specified order: MongoDB and PostgreSQL break the tie differently. Sorted by the RESOLVED id - by which record it is - so a wrong member still differs, and the ORDER is still reported (reportOrder) as a declared (order) class, never hidden." },
  // ---- GET /api/v1/global/audit-logs/stats: tie order of the counts ---------------------------
  { kind: "sort-array", route: "/api/v1/global/audit-logs/stats", pointer: "/data/entityTypeStats", by: "entityType", byValue: true, reportOrder: true, reason: "getAuditLogStats counts a findMany with NO orderBy into a Map (first-seen order) and sorts by count only, so entity types that tie on count keep the engines' unspecified row order. Keyed by entityType BY VALUE, every count is compared against the same entityType's count; the order is reported (reportOrder) as a declared (order) class." },
];

// No route of this lane answers a money field on a reached arm (ReservationLink.depositMinor is on the
// reservation-link page's 200 arm, which is UNREACHED - no raw token exists).
export const AUTH_AUDIT_MONEY_POINTERS: Record<string, string> = {};
