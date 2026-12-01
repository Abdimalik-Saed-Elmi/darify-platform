/*
 * THE DECLARED NORMALISATION ALLOWLIST for M2 lane `m2-tenancy-people`, per route and per JSON pointer.
 * A LIST, not a pattern, and an entry that matches nothing in a whole run FAILS the run.
 *
 * EMPTY ON THE FIRST RUN BY CONSTRUCTION, then filled ONLY with what this lane's own run produced:
 * `resolve-id` rules DERIVED by scripts/m2/derive-resolve-id-rules.mjs from the first undeclared run,
 * never written by hand (the m2-leases method, unchanged). The first undeclared run (404 differences)
 * gave 25 rules; the 5 groups that are not id spellings are all `legacyId` and stay differences.
 * No sort-array or ordered-array rule was needed: no order differed anywhere.
 *
 * WHAT IS DELIBERATELY NOT HERE: money (compared exactly, no epsilon, never normalised); `legacyId`
 * (an ADR-018 field the migration adds, DECLARED as a difference); timestamps.
 */
import type { NormalisationRule } from "./normalisation";

export const TENANCY_PEOPLE_RULES: NormalisationRule[] = [
  { kind: "resolve-id", route: "/api/v1/admin/persons/:personId", pointer: "/data/id", model: "Person", reason: "7 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/persons", pointer: "/data/[]/id", model: "Person", reason: "23 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId/leases", pointer: "/data/[]/companyId", model: "Company", reason: "33 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId/leases", pointer: "/data/[]/id", model: "Lease", reason: "33 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Lease row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId/leases", pointer: "/data/[]/unit/building/id", model: "Building", reason: "33 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId/leases", pointer: "/data/[]/unit/id", model: "Unit", reason: "33 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId/leases", pointer: "/data/[]/unitId", model: "Unit", reason: "33 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/unit-types/:unitTypeId", pointer: "/data/companyId", model: "Company", reason: "4 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/unit-types/:unitTypeId", pointer: "/data/id", model: "UnitType", reason: "4 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UnitType row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/unit-types", pointer: "/data/[]/companyId", model: "Company", reason: "10 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/unit-types", pointer: "/data/[]/id", model: "UnitType", reason: "10 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UnitType row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/users/:userId", pointer: "/data/id", model: "User", reason: "13 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/users/:userId", pointer: "/data/staffAssignments/[]/building/id", model: "Building", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/users/:userId", pointer: "/data/staffAssignments/[]/buildingId", model: "Building", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/users/:userId", pointer: "/data/staffAssignments/[]/id", model: "StaffAssignment", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the StaffAssignment row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/users/:userId", pointer: "/data/tenant/id", model: "Tenant", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Tenant row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/users", pointer: "/data/[]/id", model: "User", reason: "13 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/users", pointer: "/data/[]/staffAssignments/[]/building/id", model: "Building", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/users", pointer: "/data/[]/staffAssignments/[]/buildingId", model: "Building", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/users", pointer: "/data/[]/staffAssignments/[]/id", model: "StaffAssignment", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the StaffAssignment row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/users", pointer: "/data/[]/tenant/id", model: "Tenant", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Tenant row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/unit-types/:unitTypeId", pointer: "/data/companyId", model: "Company", reason: "8 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/unit-types/:unitTypeId", pointer: "/data/id", model: "UnitType", reason: "8 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UnitType row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/unit-types", pointer: "/data/[]/companyId", model: "Company", reason: "20 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/unit-types", pointer: "/data/[]/id", model: "UnitType", reason: "20 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UnitType row the MongoDB side names." },
];

/** Money pointers this lane's routes carry beyond normalisation.ts's MONEY_POINTERS (pointer-keyed; a
 *  money difference is TAGGED, never normalised). GET /tenants/:tenantId/leases answers whole Lease rows. */
export const TENANCY_PEOPLE_MONEY_POINTERS: Record<string, string> = {
  "/data/[]/rentAmount": "Lease.rentAmount - MONEY (tenant's leases)",
  "/data/[]/securityDeposit": "Lease.securityDeposit - MONEY (tenant's leases)",
  "/data/[]/discountAmount": "Lease.discountAmount - MONEY (tenant's leases)",
  "/data/[]/depositDeductionCleaning": "Lease.depositDeductionCleaning - MONEY (tenant's leases)",
  "/data/[]/depositDeductionDamages": "Lease.depositDeductionDamages - MONEY (tenant's leases)",
  "/data/[]/depositDeductionUnpaidRent": "Lease.depositDeductionUnpaidRent - MONEY (tenant's leases)",
  "/data/[]/depositDeductionOther": "Lease.depositDeductionOther - MONEY (tenant's leases)",
  "/data/[]/refundAmount": "Lease.refundAmount - MONEY (tenant's leases)",
};
