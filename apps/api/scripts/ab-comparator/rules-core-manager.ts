/*
 * THE DECLARED NORMALISATION ALLOWLIST for M2 worker `m2-core-manager`, per route and per JSON
 * pointer. It is a LIST, not a pattern: there is no wildcard for a field name, and an entry that
 * matches nothing in a whole run FAILS the run, because an allowlist entry that matches nothing is a
 * stale rule and a stale rule is how an allowlist stops being a measurement.
 *
 * AN ID IS NORMALISED BY RESOLUTION, never by shape. Every id on the PostgreSQL side is a derived
 * 25-character surrogate and every id on the MongoDB side is a 24-character hex ObjectId, so a rule
 * that compared equal "anything that looks like an id" would compare equal exactly where a route
 * returns THE WRONG RECORD'S ID - the defect a database swap introduces. A `resolve-id` rule reads
 * the PostgreSQL row's `legacy_id` back out of the database and requires it to EQUAL the MongoDB
 * side's id, so two ids compare equal only when they denote the same record.
 *
 * EVERY `model` BELOW WAS READ OUT OF THE DATABASE, not inferred from the field's name: the
 * PostgreSQL value of each difference was looked up across all 26 migrated tables and the model it
 * resolved to is the model named. `/data/[]/id` is an Ownership on one route and a Unit on another,
 * which is why a rule is keyed by ROUTE AND POINTER and never by pointer alone.
 *
 * WHAT IS DELIBERATELY NOT HERE:
 *   - `legacyId`. It is DECLARED AS A DIFFERENCE in expected-differences-core-manager.json, not
 *     normalised, because it is an ADR-018 violation the migration introduces on every record of
 *     every route and normalising it would hide it.
 *   - money. No money pointer is normalised at all, and money is compared exactly with no epsilon.
 *   - timestamps. `createdAt`/`updatedAt` are carried value-for-value by the migration, so any
 *     difference in one is real.
 */
import type { NormalisationRule } from "./normalisation";

export const CORE_MANAGER_RULES: NormalisationRule[] = [
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId", pointer: "/data/companyId", model: "Company", reason: "3 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId", pointer: "/data/id", model: "Building", reason: "3 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId", pointer: "/data/staffAssignments/[]/id", model: "StaffAssignment", reason: "3 id(s) on this route; the PostgreSQL value resolves to a StaffAssignment row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId", pointer: "/data/staffAssignments/[]/user/id", model: "User", reason: "3 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId", pointer: "/data/units/[]/id", model: "Unit", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/assignedTo/id", model: "User", reason: "2 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/assignedToId", model: "User", reason: "2 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/buildingId", model: "Building", reason: "4 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/companyId", model: "Company", reason: "4 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/id", model: "MaintenanceRequest", reason: "4 id(s) on this route; the PostgreSQL value resolves to a MaintenanceRequest row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/reportedBy/id", model: "User", reason: "4 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/reportedById", model: "User", reason: "4 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/unit/id", model: "Unit", reason: "3 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests/:maintenanceId", pointer: "/data/unitId", model: "Unit", reason: "3 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/assignedTo/id", model: "User", reason: "2 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/assignedToId", model: "User", reason: "2 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/buildingId", model: "Building", reason: "4 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/companyId", model: "Company", reason: "4 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/id", model: "MaintenanceRequest", reason: "4 id(s) on this route; the PostgreSQL value resolves to a MaintenanceRequest row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/reportedBy/id", model: "User", reason: "4 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/reportedById", model: "User", reason: "4 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/unit/id", model: "Unit", reason: "3 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests", pointer: "/data/[]/unitId", model: "Unit", reason: "3 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/units/:unitId", pointer: "/data/buildingId", model: "Building", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/units/:unitId", pointer: "/data/companyId", model: "Company", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/units/:unitId", pointer: "/data/id", model: "Unit", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/units/:unitId", pointer: "/data/unitTypeCatalog/id", model: "UnitType", reason: "41 id(s) on this route; the PostgreSQL value resolves to a UnitType row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/units/:unitId", pointer: "/data/unitTypeId", model: "UnitType", reason: "41 id(s) on this route; the PostgreSQL value resolves to a UnitType row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/units", pointer: "/data/[]/buildingId", model: "Building", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/units", pointer: "/data/[]/companyId", model: "Company", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/units", pointer: "/data/[]/id", model: "Unit", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/units", pointer: "/data/[]/unitTypeCatalog/id", model: "UnitType", reason: "41 id(s) on this route; the PostgreSQL value resolves to a UnitType row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings/:buildingId/units", pointer: "/data/[]/unitTypeId", model: "UnitType", reason: "41 id(s) on this route; the PostgreSQL value resolves to a UnitType row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings", pointer: "/data/[]/companyId", model: "Company", reason: "6 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings", pointer: "/data/[]/id", model: "Building", reason: "6 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings", pointer: "/data/[]/staffAssignments/[]/user/id", model: "User", reason: "6 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/buildings", pointer: "/data/[]/units/[]/id", model: "Unit", reason: "84 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId", pointer: "/data/id", model: "User", reason: "14 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId", pointer: "/data/ownerships/[]/companyId", model: "Company", reason: "96 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId", pointer: "/data/ownerships/[]/id", model: "Ownership", reason: "96 id(s) on this route; the PostgreSQL value resolves to a Ownership row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId", pointer: "/data/ownerships/[]/ownerId", model: "User", reason: "96 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId", pointer: "/data/ownerships/[]/unit/building/id", model: "Building", reason: "96 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId", pointer: "/data/ownerships/[]/unit/buildingId", model: "Building", reason: "96 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId", pointer: "/data/ownerships/[]/unit/id", model: "Unit", reason: "96 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId", pointer: "/data/ownerships/[]/unitId", model: "Unit", reason: "96 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/owner/id", model: "User", reason: "14 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/ownerships/[]/id", model: "Ownership", reason: "96 id(s) on this route; the PostgreSQL value resolves to a Ownership row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/ownerships/[]/unit/building/id", model: "Building", reason: "96 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/ownerships/[]/unit/id", model: "Unit", reason: "96 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/transactions/[]/companyId", model: "Company", reason: "270 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/transactions/[]/id", model: "OwnerLedgerTransaction", reason: "270 id(s) on this route; the PostgreSQL value resolves to a OwnerLedgerTransaction row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/transactions/[]/owner/id", model: "User", reason: "270 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/transactions/[]/ownerId", model: "User", reason: "270 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/transactions/[]/recordedBy/id", model: "User", reason: "270 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/transactions/[]/recordedById", model: "User", reason: "270 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/transactions/[]/unit/building/id", model: "Building", reason: "254 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/transactions/[]/unit/id", model: "Unit", reason: "254 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/transactions/[]/unitId", model: "Unit", reason: "254 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/summary", pointer: "/data/buildings/[]/id", model: "Building", reason: "8 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/summary", pointer: "/data/owner/id", model: "User", reason: "14 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/units", pointer: "/data/[]/leaseId", model: "Lease", reason: "25 id(s) on this route; the PostgreSQL value resolves to a Lease row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/units", pointer: "/data/[]/ownershipId", model: "Ownership", reason: "34 id(s) on this route; the PostgreSQL value resolves to a Ownership row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/units", pointer: "/data/[]/tenant/id", model: "Tenant", reason: "25 id(s) on this route; the PostgreSQL value resolves to a Tenant row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/units", pointer: "/data/[]/unit/building/id", model: "Building", reason: "34 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners/:ownerId/units", pointer: "/data/[]/unit/id", model: "Unit", reason: "34 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners", pointer: "/data/[]/id", model: "User", reason: "14 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners", pointer: "/data/[]/ownerships/[]/unit/building/id", model: "Building", reason: "14 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/owners", pointer: "/data/[]/ownerships/[]/unit/buildingId", model: "Building", reason: "14 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/activeLease/id", model: "Lease", reason: "30 id(s) on this route; the PostgreSQL value resolves to a Lease row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/activeLease/tenants/[]/id", model: "LeaseTenant", reason: "30 id(s) on this route; the PostgreSQL value resolves to a LeaseTenant row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/activeLease/tenants/[]/tenant/id", model: "Tenant", reason: "30 id(s) on this route; the PostgreSQL value resolves to a Tenant row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/activeLease/tenants/[]/tenant/user/id", model: "User", reason: "3 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/assignment/id", model: "Ownership", reason: "40 id(s) on this route; the PostgreSQL value resolves to a Ownership row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/assignment/owner/id", model: "User", reason: "40 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/assignment/ownerId", model: "User", reason: "40 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/invoices/[]/id", model: "Invoice", reason: "86 id(s) on this route; the PostgreSQL value resolves to a Invoice row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/invoices/[]/payments/[]/id", model: "FinancialPayment", reason: "84 id(s) on this route; the PostgreSQL value resolves to a FinancialPayment row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/invoices/[]/payments/[]/paymentMethod/id", model: "PaymentMethod", reason: "84 id(s) on this route; the PostgreSQL value resolves to a PaymentMethod row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/invoices/[]/tenant/id", model: "Tenant", reason: "86 id(s) on this route; the PostgreSQL value resolves to a Tenant row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/leases/[]/id", model: "Lease", reason: "30 id(s) on this route; the PostgreSQL value resolves to a Lease row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/leases/[]/tenants/[]/id", model: "LeaseTenant", reason: "30 id(s) on this route; the PostgreSQL value resolves to a LeaseTenant row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/leases/[]/tenants/[]/tenant/id", model: "Tenant", reason: "30 id(s) on this route; the PostgreSQL value resolves to a Tenant row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/leases/[]/tenants/[]/tenant/user/id", model: "User", reason: "3 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/ledgerTransactions/[]/companyId", model: "Company", reason: "170 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/ledgerTransactions/[]/id", model: "OwnerLedgerTransaction", reason: "170 id(s) on this route; the PostgreSQL value resolves to a OwnerLedgerTransaction row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/ledgerTransactions/[]/ownerId", model: "User", reason: "170 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/ledgerTransactions/[]/recordedBy/id", model: "User", reason: "170 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/ledgerTransactions/[]/recordedById", model: "User", reason: "170 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/ledgerTransactions/[]/unitId", model: "Unit", reason: "170 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/unit/building/id", model: "Building", reason: "40 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/unit/id", model: "Unit", reason: "40 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId", pointer: "/data/building/id", model: "Building", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId", pointer: "/data/buildingId", model: "Building", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId", pointer: "/data/companyId", model: "Company", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId", pointer: "/data/currentLease/id", model: "Lease", reason: "32 id(s) on this route; the PostgreSQL value resolves to a Lease row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId", pointer: "/data/currentLease/tenants/[]/id", model: "LeaseTenant", reason: "32 id(s) on this route; the PostgreSQL value resolves to a LeaseTenant row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId", pointer: "/data/currentLease/tenants/[]/tenant/id", model: "Tenant", reason: "32 id(s) on this route; the PostgreSQL value resolves to a Tenant row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId", pointer: "/data/currentLease/tenants/[]/tenant/user/id", model: "User", reason: "3 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId", pointer: "/data/currentTenant/id", model: "Tenant", reason: "32 id(s) on this route; the PostgreSQL value resolves to a Tenant row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId", pointer: "/data/currentTenant/user/id", model: "User", reason: "3 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId", pointer: "/data/id", model: "Unit", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId", pointer: "/data/occupancyTenants/[]/tenant/id", model: "Tenant", reason: "32 id(s) on this route; the PostgreSQL value resolves to a Tenant row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId", pointer: "/data/occupancyTenants/[]/tenant/user/id", model: "User", reason: "3 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId", pointer: "/data/unitTypeCatalog/id", model: "UnitType", reason: "41 id(s) on this route; the PostgreSQL value resolves to a UnitType row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId", pointer: "/data/unitTypeId", model: "UnitType", reason: "41 id(s) on this route; the PostgreSQL value resolves to a UnitType row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/fee-settings", pointer: "/data/unitId", model: "Unit", reason: "4 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/leases", pointer: "/data/[]/companyId", model: "Company", reason: "32 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/leases", pointer: "/data/[]/id", model: "Lease", reason: "32 id(s) on this route; the PostgreSQL value resolves to a Lease row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/leases", pointer: "/data/[]/tenants/[]/id", model: "LeaseTenant", reason: "32 id(s) on this route; the PostgreSQL value resolves to a LeaseTenant row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/leases", pointer: "/data/[]/tenants/[]/leaseId", model: "Lease", reason: "32 id(s) on this route; the PostgreSQL value resolves to a Lease row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/leases", pointer: "/data/[]/tenants/[]/tenant/id", model: "Tenant", reason: "32 id(s) on this route; the PostgreSQL value resolves to a Tenant row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/leases", pointer: "/data/[]/tenants/[]/tenant/user/id", model: "User", reason: "3 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/leases", pointer: "/data/[]/tenants/[]/tenantId", model: "Tenant", reason: "32 id(s) on this route; the PostgreSQL value resolves to a Tenant row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/leases", pointer: "/data/[]/unitId", model: "Unit", reason: "32 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/ownerships", pointer: "/data/[]/companyId", model: "Company", reason: "40 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/ownerships", pointer: "/data/[]/id", model: "Ownership", reason: "40 id(s) on this route; the PostgreSQL value resolves to a Ownership row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/ownerships", pointer: "/data/[]/owner/id", model: "User", reason: "40 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/ownerships", pointer: "/data/[]/ownerId", model: "User", reason: "40 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units/:unitId/ownerships", pointer: "/data/[]/unitId", model: "Unit", reason: "40 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units", pointer: "/data/[]/building/id", model: "Building", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units", pointer: "/data/[]/buildingId", model: "Building", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units", pointer: "/data/[]/companyId", model: "Company", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units", pointer: "/data/[]/id", model: "Unit", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/manager/units", pointer: "/data/[]/unitTypeCatalog/id", model: "UnitType", reason: "40 id(s) on this route; the PostgreSQL value resolves to a UnitType row through legacy_id." },
  /*
   * Added by hand after the generator set it aside, and the reason is worth keeping: the generator
   * refuses a whole class in which ANY difference fails to resolve, and on the unsorted first run one
   * element of this array was a Unit carrying no unitTypeId at all, so the class was filed as "not an
   * id". It is an id: `caaem5fj4selrem9uc7vruceh` is the unit_type row whose legacy_id is
   * `6afd5936cb73743928a01e2a`, read back from the database with psql. A null on one side is still
   * compared as a value by a resolve-id rule, so resolving the rest hides nothing.
   */
  { kind: "resolve-id", route: "/api/v1/manager/units", pointer: "/data/[]/unitTypeId", model: "UnitType", reason: "41 id(s) on this route; the PostgreSQL value resolves to a UnitType row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units/:unitId", pointer: "/data/ownership/id", model: "Ownership", reason: "44 id(s) on this route; the PostgreSQL value resolves to a Ownership row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units/:unitId", pointer: "/data/unit/building/id", model: "Building", reason: "44 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units/:unitId", pointer: "/data/unit/buildingId", model: "Building", reason: "44 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units/:unitId", pointer: "/data/unit/companyId", model: "Company", reason: "44 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units/:unitId", pointer: "/data/unit/id", model: "Unit", reason: "44 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units/:unitId", pointer: "/data/unit/unitTypeId", model: "UnitType", reason: "39 id(s) on this route; the PostgreSQL value resolves to a UnitType row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units", pointer: "/data/[]/companyId", model: "Company", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units", pointer: "/data/[]/id", model: "Ownership", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Ownership row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units", pointer: "/data/[]/ownerId", model: "User", reason: "42 id(s) on this route; the PostgreSQL value resolves to a User row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units", pointer: "/data/[]/unit/building/id", model: "Building", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units", pointer: "/data/[]/unit/buildingId", model: "Building", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Building row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units", pointer: "/data/[]/unit/companyId", model: "Company", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Company row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units", pointer: "/data/[]/unit/id", model: "Unit", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units", pointer: "/data/[]/unit/unitTypeId", model: "UnitType", reason: "39 id(s) on this route; the PostgreSQL value resolves to a UnitType row through legacy_id." },
  { kind: "resolve-id", route: "/api/v1/property-owner/units", pointer: "/data/[]/unitId", model: "Unit", reason: "42 id(s) on this route; the PostgreSQL value resolves to a Unit row through legacy_id." },


  /*
   * THE ARRAYS, COMPARED BY RESOLVED IDENTITY - and their ORDER kept, not sorted away.
   *
   * Derived mechanically from the resolve-id rules above: wherever an element's OWN id is
   * resolved one level down, the array above it is compared by that resolved identity. Without
   * it, element i on one side is a DIFFERENT RECORD from element i on the other and every field
   * of it is reported as a difference - which is how one order change becomes two hundred value
   * differences and buries whatever else is there.
   *
   * reportOrder is set on every one of them, because every one of these lists comes from a
   * handler that orders it EXPLICITLY (BuildingUnitController.ts:343, BuildingController.ts:286,
   * BuildingMaintenanceController.ts:78, UnitCompanyController.ts:198,
   * OwnerFinanceController.ts:206, UnitAssignmentController.ts:50/232/388/649/662,
   * OwnerProfileController.ts:94/269, OwnerController.ts:45/136/199, OwnershipController.ts:63,
   * LeaseController.ts:140/290/339, PropertyOwnerController.ts:283/456). An order a handler asked
   * for is part of the answer ADR-018 freezes, so it is reported once per request and declared,
   * never hidden.
   */
  { kind: "sort-array", route: "/api/v1/manager/buildings/:buildingId", pointer: "/data/staffAssignments", by: "id", reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort. `staffAssignments` is an `include` with NO `orderBy` (BuildingController.ts:267, 360): the handler never promised an order, so there is none to freeze - M1c's own two sort-array rules say exactly this. reportOrder is therefore NOT set." },
  { kind: "sort-array", route: "/api/v1/manager/buildings/:buildingId", pointer: "/data/units", by: "id", reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort. The `units` include has NO `orderBy` (BuildingController.ts:377) and reportOrder is therefore NOT set. THE PLANT PROVED WHY THIS MATTERS: with reportOrder on, the order difference this class reported CHANGED when the plant's UPDATE rewrote one unit row - PostgreSQL returned the un-ordered include in a new heap order - and the gate failed after a revert that the checksum proved had landed. An order no handler asked for is not a fact about the two systems; it is a fact about where a row happens to sit." },
  { kind: "sort-array", route: "/api/v1/manager/buildings/:buildingId/maintenance-requests", pointer: "/data", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/buildings/:buildingId/units", pointer: "/data", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/buildings", pointer: "/data", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/buildings", pointer: "/data/[]/units", by: "id", reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort. The `units` include has NO `orderBy` (BuildingController.ts:281-284) and reportOrder is therefore NOT set; see the note on the same include under GET /manager/buildings/:buildingId, which the plant reddened and which is the reason this rule is opt-in." },
  /*
   * OWNER RULING I, 26 November 2026 - THE ORDER OF THESE THREE LISTS IS NO LONGER COMPARED.
   *
   * The three rules marked `RULING I` below - the `ownerships` of `manager/owners/:ownerId` and of
   * `manager/owners/:ownerId/ledger`, and the `data` of `property-owner/units` - had
   * `reportOrder: true` and no longer do. Their handlers order by `{ startDate: 'desc' }` ALONE,
   * both owners in the fixture hold ownerships that tie on startDate (abdirahman.owner sixteen, all
   * on one date; khadija.owner six and two), and each engine breaks the tie its own way. "If the old
   * system's order was arbitrary, comparing it is comparing noise - and an oracle that fails on noise
   * teaches people to ignore it." The members are still compared, element for element, by resolved
   * identity: a wrong, missing or extra ownership still fails.
   *
   * THE MEASUREMENT THAT MAKES THIS A NARROWING AND NOT A DELETION: scripts/m2/prove-order-is-a-tie.mjs,
   * run against the last report that still carried the order
   * (docs/docs/findings/M2-core-manager-hygiene-1126/prove-order-is-a-tie.json): all 10 members held
   * the same rows on both sides and BOTH sides were non-increasing in startDate, so the two differed
   * only inside runs of equal startDates. Its negative control fails, exit 1.
   *
   * WHAT THIS COMPARATOR CAN NO LONGER SEE ON THESE THREE LISTS, stated so nobody has to find it:
   *   - a side that stops honouring `ORDER BY startDate desc` AT ALL. The probe checked that once, on
   *     26 November; nothing checks it now. To re-measure, put `reportOrder: true` back on these
   *     three rules, run the comparator, and run the probe on that report.
   *   - any change in the order of tied rows, in either direction.
   *
   * WHAT IS STILL UNEXPLAINED, AND NARROWING THE COMPARISON IS NOT AN ANSWER TO IT: on the
   * 25 November recording abdirahman.owner's sixteen fully-tied rows came back in the SAME order on
   * both sides; in every PostgreSQL database built from empty since (26 Nov 05:18, 06:18, 14:xx) they
   * did not. The plan did not grow and the source did not move (the 06:18 control). NOBODY HAS
   * EXPLAINED WHY THE BEHAVIOUR CHANGED BETWEEN RUNS. The order is not compared any more; the
   * question is still open.
   *
   * AND THE TICKET IS NOT OPTIONAL (the same ruling): one of the three is the OWNER LEDGER. A human
   * reads a ledger in an order, so the tie-break is a product question that must be answered before
   * the owner ledger ships on PostgreSQL. This narrowing does not answer it.
   */
  /* RULING I: order not compared */ { kind: "sort-array", route: "/api/v1/manager/owners/:ownerId", pointer: "/data/ownerships", by: "id", reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  /* RULING I: order not compared */ { kind: "sort-array", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/ownerships", by: "id", reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/owners/:ownerId/ledger", pointer: "/data/transactions", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/owners/:ownerId/summary", pointer: "/data/buildings", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/owners", pointer: "/data", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/activeLease/tenants", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/invoices", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/invoices/[]/payments", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/leases", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/leases/[]/tenants", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/units/:unitId/assignment", pointer: "/data/ledgerTransactions", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/units/:unitId", pointer: "/data/currentLease/tenants", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/units/:unitId/leases", pointer: "/data", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/units/:unitId/leases", pointer: "/data/[]/tenants", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/units/:unitId/ownerships", pointer: "/data", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  { kind: "sort-array", route: "/api/v1/manager/units", pointer: "/data", by: "id", reportOrder: true, reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
  /* RULING I: order not compared */ { kind: "sort-array", route: "/api/v1/property-owner/units", pointer: "/data", by: "id", reason: "Compared by RESOLVED identity, so a wrong member cannot hide behind the sort; and `reportOrder` keeps the order itself, because this handler orders this list EXPLICITLY and ADR-018 freezes the body it comes back in." },
];
