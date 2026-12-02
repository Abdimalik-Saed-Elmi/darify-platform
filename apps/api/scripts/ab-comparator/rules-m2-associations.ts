/*
 * THE DECLARED NORMALISATION ALLOWLIST for M2 worker `m2-associations`, per route and per JSON
 * pointer. A LIST, not a pattern, and an entry that matches nothing in a whole run FAILS the run.
 *
 * TWO KINDS, and nothing else:
 *
 *   resolve-id   DERIVED, NOT WRITTEN: scripts/m2/derive-resolve-id-rules.mjs read the first run's
 *                report and made a rule for a (route, pointer) ONLY when EVERY difference at it was a
 *                PostgreSQL id whose legacy_id IS the MongoDB side's id, all of ONE model, read out of
 *                the database. A route answering with a different record's id stays a difference.
 *   sort-array   ALWAYS with reportOrder. Every one of these arrays is ordered EXPLICITLY by the
 *                handler, and every one of those orders ends on AN ID (an `id`/`unitId` tie-break or
 *                a string sort of ids). An ObjectId's spelling is its creation time; a derived
 *                surrogate's is not. So the order MOVES on PostgreSQL by construction. Sorting by the
 *                RESOLVED id lets the MEMBERS be compared one for one - a wrong member is still a
 *                difference - and reportOrder emits the order itself at `<pointer>/(order)`, which is
 *                then DECLARED with this reason in expected-differences-associations.json. Hidden, never.
 *
 * WHAT IS DELIBERATELY NOT HERE: money (compared exactly, no epsilon, never normalised); `legacyId`
 * (an ADR-018 field the migration adds, DECLARED as a difference, as in m2-core-manager); timestamps.
 */
import type { NormalisationRule } from "./normalisation";

export const ASSOCIATIONS_RULES: NormalisationRule[] = [
  { kind: "sort-array", route: "/api/v1/admin/associations/:associationId", pointer: "/data/history/units", by: "unitId", reportOrder: true, reason: "Members compared by RESOLVED identity after sorting, and the ORDER REPORTED at /(order) to be declared, never hidden: association.service.ts:629 orders the Unit roles by effectiveFrom then `id`; every role here starts on the same day, so the order IS the id order - an ObjectId (creation time) on MongoDB and a derived surrogate on PostgreSQL." },
  { kind: "sort-array", route: "/api/v1/admin/associations/:associationId", pointer: "/data/history/quotaSchedules/[]/quotas", by: "unitId", reportOrder: true, reason: "Members compared by RESOLVED identity after sorting, and the ORDER REPORTED at /(order) to be declared, never hidden: association.service.ts:630 orders quotas by version then `unitId` - an ORDER BY AN ID, so it follows the id's spelling on each side." },
  { kind: "sort-array", route: "/api/v1/admin/associations/:associationId/period-owners", pointer: "/data", by: "unitId", reportOrder: true, reason: "Members compared by RESOLVED identity after sorting, and the ORDER REPORTED at /(order) to be declared, never hidden: association.service.ts:738 sorts the Unit ids as STRINGS (`.sort()`): the order is the id's spelling, ObjectId hex on MongoDB and the derived surrogate on PostgreSQL." },
  { kind: "sort-array", route: "/api/v1/admin/assoc/associations/:associationId/levy-exclusions", pointer: "/data", by: "id", reportOrder: true, reason: "Members compared by RESOLVED identity after sorting, and the ORDER REPORTED at /(order) to be declared, never hidden: levy-run.service.ts:389 orders by periodStart then `unitId` - an ORDER BY AN ID inside one period." },
  { kind: "sort-array", route: "/api/v1/admin/associations/:associationId/arrears", pointer: "/data/rows", by: "personId", reportOrder: true, reason: "Members compared by RESOLVED identity after sorting, and the ORDER REPORTED at /(order) to be declared, never hidden: levy-arrears.service.ts:92 breaks ties between equal balances by `personId.localeCompare` - an ORDER BY AN ID's spelling." },
  { kind: "sort-array", route: "/api/v1/admin/associations/:associationId/building-attachments", pointer: "/data/periods/[]/committee", by: "id", reportOrder: true, reason: "Members compared by RESOLVED identity after sorting, and the ORDER REPORTED at /(order) to be declared, never hidden: building-attachment.service.ts:653/657 sort by start date only; every member starts the same day, so the order is the rows' read order (id order on each side)." },
  { kind: "sort-array", route: "/api/v1/admin/associations/:associationId/building-attachments", pointer: "/data/periods/[]/sharedParts", by: "id", reportOrder: true, reason: "Members compared by RESOLVED identity after sorting, and the ORDER REPORTED at /(order) to be declared, never hidden: As committee: sorted by start date only, every shared part starts the same day." },
  { kind: "sort-array", route: "/api/v1/admin/associations/buildings/:buildingId/attachments", pointer: "/data/periods/[]/committee", by: "id", reportOrder: true, reason: "Members compared by RESOLVED identity after sorting, and the ORDER REPORTED at /(order) to be declared, never hidden: As on the association's attachment read: start-date sort with every start equal." },
  { kind: "sort-array", route: "/api/v1/admin/associations/buildings/:buildingId/attachments", pointer: "/data/periods/[]/sharedParts", by: "id", reportOrder: true, reason: "Members compared by RESOLVED identity after sorting, and the ORDER REPORTED at /(order) to be declared, never hidden: As on the association's attachment read: start-date sort with every start equal." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/budgets", pointer: "/data/[]/associationId", model: "Association", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Association row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/budgets", pointer: "/data/[]/companyId", model: "Company", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/budgets", pointer: "/data/[]/createdById", model: "User", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/budgets", pointer: "/data/[]/id", model: "AssocBudget", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the AssocBudget row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levies/:levyId/notice", pointer: "/data/association/id", model: "Association", reason: "36 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Association row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levies/:levyId/notice", pointer: "/data/levy/id", model: "Levy", reason: "36 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Levy row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levies/:levyId/notice", pointer: "/data/owner/personId", model: "Person", reason: "36 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levies/:levyId/notice", pointer: "/data/unit/unitId", model: "Unit", reason: "36 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levies", pointer: "/data/[]/associationId", model: "Association", reason: "68 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Association row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levies", pointer: "/data/[]/companyId", model: "Company", reason: "68 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levies", pointer: "/data/[]/id", model: "Levy", reason: "68 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Levy row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levies", pointer: "/data/[]/levyRunId", model: "LevyRun", reason: "68 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LevyRun row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levies", pointer: "/data/[]/personId", model: "Person", reason: "68 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levies", pointer: "/data/[]/unitId", model: "Unit", reason: "68 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levy-exclusions", pointer: "/data/[]/associationId", model: "Association", reason: "8 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Association row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levy-exclusions", pointer: "/data/[]/companyId", model: "Company", reason: "8 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levy-exclusions", pointer: "/data/[]/excludedById", model: "User", reason: "8 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/building-attachments", pointer: "/data/periods/[]/associationId", model: "Association", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Association row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/building-attachments", pointer: "/data/periods/[]/buildingId", model: "Building", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/building-attachments", pointer: "/data/periods/[]/id", model: "AssocBuildingAttachment", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the AssocBuildingAttachment row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/building-attachments", pointer: "/data/periods/[]/ownerPersonId", model: "Person", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId", pointer: "/data/id", model: "Association", reason: "4 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Association row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId", pointer: "/data/moneyAccountId", model: "Account", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Account row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId", pointer: "/data/units/[]/buildingId", model: "Building", reason: "52 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId", pointer: "/data/units/[]/owners/[]/ownershipId", model: "Ownership", reason: "46 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Ownership row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId", pointer: "/data/units/[]/owners/[]/personId", model: "Person", reason: "46 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId", pointer: "/data/units/[]/unitId", model: "Unit", reason: "52 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/levy-payments/:levyPaymentId/receipt", pointer: "/data/association/id", model: "Association", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Association row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/levy-payments/:levyPaymentId/receipt", pointer: "/data/owner/personId", model: "Person", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/levy-payments/:levyPaymentId/receipt", pointer: "/data/receipt/id", model: "LevyPayment", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LevyPayment row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/levy-payments", pointer: "/data/[]/accountId", model: "Account", reason: "6 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Account row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/levy-payments", pointer: "/data/[]/allocations/[]/companyId", model: "Company", reason: "6 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/levy-payments", pointer: "/data/[]/allocations/[]/id", model: "LevyAllocation", reason: "6 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LevyAllocation row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/levy-payments", pointer: "/data/[]/allocations/[]/levyId", model: "Levy", reason: "6 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Levy row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/levy-payments", pointer: "/data/[]/allocations/[]/levyPaymentId", model: "LevyPayment", reason: "6 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LevyPayment row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/levy-payments", pointer: "/data/[]/associationId", model: "Association", reason: "6 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Association row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/levy-payments", pointer: "/data/[]/cancelledById", model: "User", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/levy-payments", pointer: "/data/[]/companyId", model: "Company", reason: "6 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/levy-payments", pointer: "/data/[]/id", model: "LevyPayment", reason: "6 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LevyPayment row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/levy-payments", pointer: "/data/[]/personId", model: "Person", reason: "6 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/levy-payments", pointer: "/data/[]/recordedById", model: "User", reason: "6 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/buildings/:buildingId/attachments", pointer: "/data/periods/[]/associationId", model: "Association", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Association row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/buildings/:buildingId/attachments", pointer: "/data/periods/[]/buildingId", model: "Building", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Building row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/buildings/:buildingId/attachments", pointer: "/data/periods/[]/id", model: "AssocBuildingAttachment", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the AssocBuildingAttachment row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/buildings/:buildingId/attachments", pointer: "/data/periods/[]/ownerPersonId", model: "Person", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations", pointer: "/data/[]/id", model: "Association", reason: "6 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Association row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations", pointer: "/data/[]/moneyAccountId", model: "Account", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Account row the MongoDB side names." },
  // Derived on the SECOND pass, once the sort-array rules had aligned the members of the id-ordered arrays.
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levy-exclusions", pointer: "/data/[]/id", model: "AssocLevyExclusion", reason: "8 id(s) on this route; every PostgreSQL value resolves through legacy_id to the AssocLevyExclusion row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/assoc/associations/:associationId/levy-exclusions", pointer: "/data/[]/unitId", model: "Unit", reason: "8 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/arrears", pointer: "/data/rows/[]/personId", model: "Person", reason: "12 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/building-attachments", pointer: "/data/periods/[]/committee/[]/id", model: "AssocCommitteeMember", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the AssocCommitteeMember row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/building-attachments", pointer: "/data/periods/[]/committee/[]/personId", model: "Person", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/building-attachments", pointer: "/data/periods/[]/sharedParts/[]/id", model: "AssocSharedPart", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the AssocSharedPart row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId", pointer: "/data/history/quotaSchedules/[]/quotas/[]/unitId", model: "Unit", reason: "52 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId", pointer: "/data/history/units/[]/unitId", model: "Unit", reason: "52 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/period-owners", pointer: "/data/[]/result/owners/[]/ownershipIds/[]", model: "Ownership", reason: "46 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Ownership row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/period-owners", pointer: "/data/[]/result/owners/[]/personId", model: "Person", reason: "46 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/period-owners", pointer: "/data/[]/unitId", model: "Unit", reason: "52 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/buildings/:buildingId/attachments", pointer: "/data/periods/[]/committee/[]/id", model: "AssocCommitteeMember", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the AssocCommitteeMember row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/buildings/:buildingId/attachments", pointer: "/data/periods/[]/committee/[]/personId", model: "Person", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/buildings/:buildingId/attachments", pointer: "/data/periods/[]/sharedParts/[]/id", model: "AssocSharedPart", reason: "2 id(s) on this route; every PostgreSQL value resolves through legacy_id to the AssocSharedPart row the MongoDB side names." },
  /*
   * 17 resolve-id rules added 2 Dec 2026 (ticket 60 re-run): statement, owners/:personId/statement and
   * reconciliations answered 400 `associationId must be an id` on PostgreSQL until ticket 54 (PR #42) made
   * AssociationStatementController provider-aware, so their id pointers were never compared. Derived by
   * scripts/m2/derive-resolve-id-rules.mjs from the re-run first contact (M2-associations-rerun-1202/first-contact)
   * against its own PostgreSQL database. `/data/[]/bookRef` on reconciliations is NOT an id (it is the
   * composite `assoc:<associationId>`) and is declared instead.
   */
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/owners/:personId/statement", pointer: "/data/arrears/levies/[]/levyId", model: "Levy", reason: "35 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Levy row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/owners/:personId/statement", pointer: "/data/association/id", model: "Association", reason: "6 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Association row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/owners/:personId/statement", pointer: "/data/lines/[]/allocations/[]/levyId", model: "Levy", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Levy row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/owners/:personId/statement", pointer: "/data/lines/[]/levyId", model: "Levy", reason: "36 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Levy row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/owners/:personId/statement", pointer: "/data/lines/[]/paymentId", model: "LevyPayment", reason: "3 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LevyPayment row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/owners/:personId/statement", pointer: "/data/owner/personId", model: "Person", reason: "6 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Person row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/reconciliations", pointer: "/data/[]/associationId", model: "Association", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Association row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/reconciliations", pointer: "/data/[]/companyId", model: "Company", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Company row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/reconciliations", pointer: "/data/[]/id", model: "AssocReconciliation", reason: "1 id(s) on this route; every PostgreSQL value resolves through legacy_id to the AssocReconciliation row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/statement", pointer: "/data/association/id", model: "Association", reason: "4 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Association row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/statement", pointer: "/data/runs/[]/runId", model: "LevyRun", reason: "5 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LevyRun row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/statement", pointer: "/data/runs/[]/shortfalls/[]/excludedById", model: "User", reason: "8 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/statement", pointer: "/data/runs/[]/shortfalls/[]/runId", model: "LevyRun", reason: "8 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LevyRun row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/statement", pointer: "/data/runs/[]/shortfalls/[]/unitId", model: "Unit", reason: "8 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/statement", pointer: "/data/shortfall/lines/[]/excludedById", model: "User", reason: "8 id(s) on this route; every PostgreSQL value resolves through legacy_id to the User row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/statement", pointer: "/data/shortfall/lines/[]/runId", model: "LevyRun", reason: "8 id(s) on this route; every PostgreSQL value resolves through legacy_id to the LevyRun row the MongoDB side names." },
  { kind: "resolve-id", route: "/api/v1/admin/associations/:associationId/statement", pointer: "/data/shortfall/lines/[]/unitId", model: "Unit", reason: "8 id(s) on this route; every PostgreSQL value resolves through legacy_id to the Unit row the MongoDB side names." },
];

/*
 * WHICH POINTERS ARE MONEY, so a money difference is TAGGED as money. Never normalised, never an
 * epsilon. Read off the MongoDB side's own bodies for every request of the plan: every numeric leaf
 * named as an amount (`*Minor`, buckets, totals), integer minor units (ADR-010). Left out by hand:
 * `daysPastDue` (a day count) and `ownerWeightTotal` (a quota weight in basis-point-days).
 */
export const ASSOCIATIONS_MONEY_POINTERS: Record<string, string> = {
  "/data/[]/allocations/[]/amountMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/amountMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/appliedMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/arrearsMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/bankMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/bookNetMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/booksBankNowMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/booksOwnerCreditMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/booksReceivableMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/cashRecordMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/differenceMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/fundMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/leviedMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/overAppliedMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/overpaymentMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/ownerCreditMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/ownersMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/receivedMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/reopenings/[]/amountMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/residualMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/totalMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/unitAmountMinor": "integer minor units (ADR-010), compared exactly",
  "/data/[]/unitResidualMinor": "integer minor units (ADR-010), compared exactly",
  "/data/arrears/levies/[]/amountMinor": "integer minor units (ADR-010), compared exactly",
  "/data/arrears/levies/[]/outstandingMinor": "integer minor units (ADR-010), compared exactly",
  "/data/arrears/levies/[]/paidMinor": "integer minor units (ADR-010), compared exactly",
  "/data/arrears/totalMinor": "integer minor units (ADR-010), compared exactly",
  "/data/closingBalanceMinor": "integer minor units (ADR-010), compared exactly",
  "/data/creditMinor": "integer minor units (ADR-010), compared exactly",
  "/data/levy/amountMinor": "integer minor units (ADR-010), compared exactly",
  "/data/levy/outstandingMinor": "integer minor units (ADR-010), compared exactly",
  "/data/levy/paidMinor": "integer minor units (ADR-010), compared exactly",
  "/data/levy/reopenings/[]/amountMinor": "integer minor units (ADR-010), compared exactly",
  "/data/lines/[]/allocations/[]/amountMinor": "integer minor units (ADR-010), compared exactly",
  "/data/lines/[]/balanceMinor": "integer minor units (ADR-010), compared exactly",
  "/data/lines/[]/creditMinor": "integer minor units (ADR-010), compared exactly",
  "/data/lines/[]/debitMinor": "integer minor units (ADR-010), compared exactly",
  "/data/lines/[]/unappliedMinor": "integer minor units (ADR-010), compared exactly",
  "/data/notYetIssued/totalMinor": "integer minor units (ADR-010), compared exactly",
  "/data/openingBalanceMinor": "integer minor units (ADR-010), compared exactly",
  "/data/ownerCreditMinor": "integer minor units (ADR-010), compared exactly",
  "/data/receipt/allocations/[]/amountMinor": "integer minor units (ADR-010), compared exactly",
  "/data/receipt/amountMinor": "integer minor units (ADR-010), compared exactly",
  "/data/receipt/unappliedMinor": "integer minor units (ADR-010), compared exactly",
  "/data/rows/[]/buckets/overdue": "integer minor units (ADR-010), compared exactly",
  "/data/rows/[]/buckets/total": "integer minor units (ADR-010), compared exactly",
  "/data/rows/[]/ownerCreditMinor": "integer minor units (ADR-010), compared exactly",
  "/data/runs/[]/budgetMinor": "integer minor units (ADR-010), compared exactly",
  "/data/runs/[]/excludedMinor": "integer minor units (ADR-010), compared exactly",
  "/data/runs/[]/leviedMinor": "integer minor units (ADR-010), compared exactly",
  "/data/runs/[]/shortfalls/[]/amountMinor": "integer minor units (ADR-010), compared exactly",
  "/data/runs/[]/unissuedMinor": "integer minor units (ADR-010), compared exactly",
  "/data/shortfall/lines/[]/amountMinor": "integer minor units (ADR-010), compared exactly",
  "/data/shortfall/totalMinor": "integer minor units (ADR-010), compared exactly",
  "/data/totalLeviedMinor": "integer minor units (ADR-010), compared exactly",
  "/data/totalPaidMinor": "integer minor units (ADR-010), compared exactly",
  "/data/totals/budgetedMinor": "integer minor units (ADR-010), compared exactly",
  "/data/totals/leviedMinor": "integer minor units (ADR-010), compared exactly",
  "/data/totals/notYetIssuedMinor": "integer minor units (ADR-010), compared exactly",
  "/data/totals/overdue": "integer minor units (ADR-010), compared exactly",
  "/data/totals/receivedMinor": "integer minor units (ADR-010), compared exactly",
  "/data/totals/shortfallMinor": "integer minor units (ADR-010), compared exactly",
  "/data/totals/total": "integer minor units (ADR-010), compared exactly",
};
