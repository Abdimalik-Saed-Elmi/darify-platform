/*
 * THE DECLARED NORMALISATION ALLOWLIST for M2 lane `m2-tenancy-people`, per route and per JSON pointer.
 * A LIST, not a pattern, and an entry that matches nothing in a whole run FAILS the run.
 *
 * EMPTY ON THE FIRST RUN BY CONSTRUCTION, then filled ONLY with what this lane's own run produced:
 * `resolve-id` rules DERIVED by scripts/m2/derive-resolve-id-rules.mjs from the first undeclared run,
 * never written by hand (the m2-leases method, unchanged). 68 rules in three derivations (the third,
 * 4 rules, ticket 61's - below): the first
 * undeclared run (404 differences, 15 routes) gave 25; after the review of PR #24 mounted four more
 * routes, the second undeclared run - with those 25 already applied - left 3282 differences and gave 39
 * more. The 10 groups that were not id spellings then - `legacyId` (9) and LeaseTenant's ADR-054
 * `companyId` (1) - were declared by ticket 46 and are GONE since ticket 55's ADR-018 shim (97dfc41a,
 * 85028b41) hides both from PostgreSQL results; ticket 61 removed those declarations as stale.
 * No sort-array or ordered-array rule was needed on ticket 46's 19 routes: no order differed there.
 * Ticket 61 (ruling #25a) mounted five manager routes; on the one manager read where BOTH sides answer
 * 200 with an array of related rows - a manager's own GET /users/:userId - PostgreSQL returned
 * hassan.manager's two StaffAssignments in OPPOSITE orders in two consecutive comparator runs against
 * the same database, and MongoDB in one. `staffAssignments` is a `select` with NO `orderBy`
 * (CompanyUsers.Controller.ts:134-150): the handler never promised an order. One sort-array rule, by
 * RESOLVED id (rules-core-manager.ts's treatment of the same include), then the resolve-id rules for
 * that route re-derived by the script from a run with the sort applied.
 *
 * WHAT IS DELIBERATELY NOT HERE: money (compared exactly, no epsilon, never normalised); `legacyId`
 * and the ADR-054 `companyId` (fields the migration adds - hidden from results by ticket 55's shim, never
 * normalised here, so a regression of the shim surfaces as an undeclared difference); timestamps.
 */
import type { NormalisationRule } from "./normalisation";

export const TENANCY_PEOPLE_RULES: NormalisationRule[] = [
  { kind: "sort-array", route: "/api/v1/manager/users/:userId", pointer: "/data/staffAssignments", by: "id", reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort. `staffAssignments` is a `select` with NO `orderBy` (CompanyUsers.Controller.ts:134-150): the handler never promised an order, and PostgreSQL returned hassan.manager's two rows in opposite orders across two runs on one database (ticket 61). reportOrder is therefore NOT set. The admin form carries the same unordered select and has not been seen to flip; it is left as ticket 46 measured it." },
  { kind: "resolve-id", route: "/api/v1/manager/users/:userId", pointer: "/data/id", model: "User", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/users/:userId", pointer: "/data/staffAssignments/[]/building/id", model: "Building", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/users/:userId", pointer: "/data/staffAssignments/[]/buildingId", model: "Building", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/users/:userId", pointer: "/data/staffAssignments/[]/id", model: "StaffAssignment", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the StaffAssignment row the MongoDB side names." },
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
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId", pointer: "/data/companyId", model: "Company", reason: "32 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId", pointer: "/data/id", model: "Tenant", reason: "32 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Tenant row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId", pointer: "/data/leases/[]/companyId", model: "Company", reason: "33 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId", pointer: "/data/leases/[]/id", model: "Lease", reason: "33 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Lease row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId", pointer: "/data/leases/[]/leaseTenant/id", model: "LeaseTenant", reason: "33 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LeaseTenant row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId", pointer: "/data/leases/[]/unit/building/id", model: "Building", reason: "33 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId", pointer: "/data/leases/[]/unit/id", model: "Unit", reason: "33 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId", pointer: "/data/leases/[]/unitId", model: "Unit", reason: "33 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId", pointer: "/data/recentPayments/[]/id", model: "FinancialPayment", reason: "90 id(s) on this route; every PostgreSQL value resolves through legacy_id to the FinancialPayment row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId", pointer: "/data/recentPayments/[]/leaseId", model: "Lease", reason: "90 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Lease row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId", pointer: "/data/user/id", model: "User", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants/:tenantId", pointer: "/data/userId", model: "User", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants", pointer: "/data/[]/companyId", model: "Company", reason: "107 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants", pointer: "/data/[]/id", model: "Tenant", reason: "107 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Tenant row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants", pointer: "/data/[]/leaseTenants/[]/id", model: "LeaseTenant", reason: "111 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LeaseTenant row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants", pointer: "/data/[]/leaseTenants/[]/lease/id", model: "Lease", reason: "111 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Lease row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants", pointer: "/data/[]/leaseTenants/[]/lease/unit/building/id", model: "Building", reason: "111 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants", pointer: "/data/[]/leaseTenants/[]/leaseId", model: "Lease", reason: "111 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Lease row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants", pointer: "/data/[]/leaseTenants/[]/tenantId", model: "Tenant", reason: "111 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Tenant row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants", pointer: "/data/[]/user/id", model: "User", reason: "9 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/tenants", pointer: "/data/[]/userId", model: "User", reason: "9 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/unit-assignments", pointer: "/data/[]/activeLease/id", model: "Lease", reason: "55 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Lease row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/unit-assignments", pointer: "/data/[]/activeLease/tenant/id", model: "Tenant", reason: "55 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Tenant row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/unit-assignments", pointer: "/data/[]/assignment/id", model: "Ownership", reason: "69 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Ownership row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/unit-assignments", pointer: "/data/[]/assignment/owner/id", model: "User", reason: "69 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/unit-assignments", pointer: "/data/[]/assignment/ownerId", model: "User", reason: "69 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/unit-assignments", pointer: "/data/[]/building/id", model: "Building", reason: "82 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/unit-assignments", pointer: "/data/[]/buildingId", model: "Building", reason: "82 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/unit-assignments", pointer: "/data/[]/feeSettings/id", model: "UnitFeeSettings", reason: "65 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UnitFeeSettings row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/unit-assignments", pointer: "/data/[]/id", model: "Unit", reason: "82 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/unit-assignments", pointer: "/data/[]/activeLease/id", model: "Lease", reason: "93 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Lease row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/unit-assignments", pointer: "/data/[]/activeLease/tenant/id", model: "Tenant", reason: "93 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Tenant row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/unit-assignments", pointer: "/data/[]/assignment/id", model: "Ownership", reason: "108 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Ownership row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/unit-assignments", pointer: "/data/[]/assignment/owner/id", model: "User", reason: "108 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/unit-assignments", pointer: "/data/[]/assignment/ownerId", model: "User", reason: "108 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/unit-assignments", pointer: "/data/[]/building/id", model: "Building", reason: "112 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/unit-assignments", pointer: "/data/[]/buildingId", model: "Building", reason: "112 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/unit-assignments", pointer: "/data/[]/feeSettings/id", model: "UnitFeeSettings", reason: "104 id(s) on this route; every PostgreSQL value resolves through legacy_id to the UnitFeeSettings row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/manager/unit-assignments", pointer: "/data/[]/id", model: "Unit", reason: "112 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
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
  // GET /admin/tenants/:tenantId (TenantController.ts getTenant): financialSummary, the tenant's leases and recentPayments.
  "/data/financialSummary/rentAmount": "getTenant financialSummary.rentAmount - MONEY (computed; rentAmount/securityDeposit sum the STATUS-LITERAL ACTIVE leases)",
  "/data/financialSummary/securityDeposit": "getTenant financialSummary.securityDeposit - MONEY (computed; rentAmount/securityDeposit sum the STATUS-LITERAL ACTIVE leases)",
  "/data/financialSummary/totalPaid": "getTenant financialSummary.totalPaid - MONEY (computed; rentAmount/securityDeposit sum the STATUS-LITERAL ACTIVE leases)",
  "/data/financialSummary/totalOutstanding": "getTenant financialSummary.totalOutstanding - MONEY (computed; rentAmount/securityDeposit sum the STATUS-LITERAL ACTIVE leases)",
  "/data/financialSummary/totalInvoiced": "getTenant financialSummary.totalInvoiced - MONEY (computed; rentAmount/securityDeposit sum the STATUS-LITERAL ACTIVE leases)",
  "/data/financialSummary/amountApplied": "getTenant financialSummary.amountApplied - MONEY (computed; rentAmount/securityDeposit sum the STATUS-LITERAL ACTIVE leases)",
  "/data/financialSummary/rentOutstanding": "getTenant financialSummary.rentOutstanding - MONEY (computed; rentAmount/securityDeposit sum the STATUS-LITERAL ACTIVE leases)",
  "/data/financialSummary/depositOutstanding": "getTenant financialSummary.depositOutstanding - MONEY (computed; rentAmount/securityDeposit sum the STATUS-LITERAL ACTIVE leases)",
  "/data/financialSummary/invoiceTotal": "getTenant financialSummary.invoiceTotal - MONEY (computed; rentAmount/securityDeposit sum the STATUS-LITERAL ACTIVE leases)",
  "/data/financialSummary/invoicePaid": "getTenant financialSummary.invoicePaid - MONEY (computed; rentAmount/securityDeposit sum the STATUS-LITERAL ACTIVE leases)",
  "/data/financialSummary/invoiceBalance": "getTenant financialSummary.invoiceBalance - MONEY (computed; rentAmount/securityDeposit sum the STATUS-LITERAL ACTIVE leases)",
  "/data/financialSummary/invoiceDepositBilled": "getTenant financialSummary.invoiceDepositBilled - MONEY (computed; rentAmount/securityDeposit sum the STATUS-LITERAL ACTIVE leases)",
  "/data/leases/[]/rentAmount": "Lease.rentAmount - MONEY (getTenant leases)",
  "/data/leases/[]/securityDeposit": "Lease.securityDeposit - MONEY (getTenant leases)",
  "/data/leases/[]/discountAmount": "Lease.discountAmount - MONEY (getTenant leases)",
  "/data/leases/[]/refundAmount": "Lease.refundAmount - MONEY (getTenant leases)",
  "/data/recentPayments/[]/amount": "FinancialPayment.amount - MONEY (getTenant recentPayments)",
  "/data/recentPayments/[]/billedAmount": "FinancialPayment.billedAmount - MONEY (getTenant recentPayments)",
  "/data/recentPayments/[]/discountValue": "FinancialPayment.discountValue - MONEY (getTenant recentPayments)",
  "/data/recentPayments/[]/allocatedRent": "FinancialPayment.allocatedRent - MONEY (getTenant recentPayments)",
  "/data/recentPayments/[]/allocatedDeposit": "FinancialPayment.allocatedDeposit - MONEY (getTenant recentPayments)",
};
