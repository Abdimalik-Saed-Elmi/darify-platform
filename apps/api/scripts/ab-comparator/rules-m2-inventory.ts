/*
 * THE DECLARED NORMALISATION ALLOWLIST for M2 lane `m2-inventory`, per route and per JSON pointer,
 * in the shape of rules-core-manager.ts. It STARTS EMPTY, and an entry is added only for a pointer
 * this lane's own comparator run produced, with every `model` read back out of the database through
 * legacy_id. A rule that matches nothing in a whole run fails the run.
 *
 * WHAT IS DELIBERATELY NOT HERE: money (InventoryUsage.totalCost, StockBatch.totalCost,
 * StockAdjustment.valueLost and the RATE costPerUnit fields) - never normalised, never within an
 * epsilon; `legacyId`, which is declared as a difference rather than normalised; and timestamps,
 * which the migration carries value for value.
 */
import type { NormalisationRule } from "./normalisation";

/*
 * 54 resolve-id rules, every one taken from the recording run (1 December 2026): the PostgreSQL value
 * of each difference was looked up across all 21 migrated tables, and the model named is the model
 * whose row it IS and whose legacy_id EQUALS the MongoDB id. Two id pointers are deliberately NOT
 * here, because one pointer carries more than one model and a resolve-id rule names exactly one:
 *   - /data/rows/[]/sourceId on /items/:itemId/history - a StockBatch, an InventoryUsage or a
 *     StockAdjustment by row kind (polymorphic); declared as a difference instead.
 *   - /data/rows/[]/id on the same route - a composite "KIND:<id>" string built by the history
 *     service, not an id column; declared as a difference instead.
 */
export const INVENTORY_RULES: NormalisationRule[] = [
  { kind: "resolve-id", route: "/api/v1/admin/inventory/categories", pointer: "/data/[]/companyId", model: "Company", reason: "7 id(s) on this route in the recording run; the PostgreSQL value resolves to a Company row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/categories", pointer: "/data/[]/id", model: "InventoryCategory", reason: "7 id(s) on this route in the recording run; the PostgreSQL value resolves to a InventoryCategory row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/categories/:categoryId", pointer: "/data/companyId", model: "Company", reason: "3 id(s) on this route in the recording run; the PostgreSQL value resolves to a Company row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/categories/:categoryId", pointer: "/data/id", model: "InventoryCategory", reason: "3 id(s) on this route in the recording run; the PostgreSQL value resolves to a InventoryCategory row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/batches", pointer: "/data/batches/[]/cashAndBankTransactionId", model: "AccountTransaction", reason: "3 id(s) on this route in the recording run; the PostgreSQL value resolves to a AccountTransaction row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/batches", pointer: "/data/batches/[]/companyId", model: "Company", reason: "6 id(s) on this route in the recording run; the PostgreSQL value resolves to a Company row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/batches", pointer: "/data/batches/[]/id", model: "StockBatch", reason: "6 id(s) on this route in the recording run; the PostgreSQL value resolves to a StockBatch row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/batches", pointer: "/data/batches/[]/itemId", model: "InventoryItem", reason: "6 id(s) on this route in the recording run; the PostgreSQL value resolves to a InventoryItem row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/batches", pointer: "/data/batches/[]/paidFromAccountId", model: "Account", reason: "3 id(s) on this route in the recording run; the PostgreSQL value resolves to a Account row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/batches", pointer: "/data/batches/[]/recordedById", model: "User", reason: "6 id(s) on this route in the recording run; the PostgreSQL value resolves to a User row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/batches", pointer: "/data/batches/[]/supplierId", model: "Supplier", reason: "3 id(s) on this route in the recording run; the PostgreSQL value resolves to a Supplier row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/history", pointer: "/data/rows/[]/batchId", model: "StockBatch", reason: "2 id(s) on this route in the recording run; the PostgreSQL value resolves to a StockBatch row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/history", pointer: "/data/rows/[]/batches/[]/batchId", model: "StockBatch", reason: "5 id(s) on this route in the recording run; the PostgreSQL value resolves to a StockBatch row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/history", pointer: "/data/rows/[]/maintenanceRequest/id", model: "MaintenanceRequest", reason: "1 id(s) on this route in the recording run; the PostgreSQL value resolves to a MaintenanceRequest row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/history", pointer: "/data/rows/[]/unit/id", model: "Unit", reason: "2 id(s) on this route in the recording run; the PostgreSQL value resolves to a Unit row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/history", pointer: "/data/rows/[]/user/id", model: "User", reason: "12 id(s) on this route in the recording run; the PostgreSQL value resolves to a User row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/usages", pointer: "/data/usages/[]/companyId", model: "Company", reason: "5 id(s) on this route in the recording run; the PostgreSQL value resolves to a Company row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/usages", pointer: "/data/usages/[]/id", model: "InventoryUsage", reason: "5 id(s) on this route in the recording run; the PostgreSQL value resolves to a InventoryUsage row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/usages", pointer: "/data/usages/[]/itemId", model: "InventoryItem", reason: "5 id(s) on this route in the recording run; the PostgreSQL value resolves to a InventoryItem row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/usages", pointer: "/data/usages/[]/maintenanceRequest/id", model: "MaintenanceRequest", reason: "1 id(s) on this route in the recording run; the PostgreSQL value resolves to a MaintenanceRequest row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/usages", pointer: "/data/usages/[]/maintenanceRequestId", model: "MaintenanceRequest", reason: "1 id(s) on this route in the recording run; the PostgreSQL value resolves to a MaintenanceRequest row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/usages", pointer: "/data/usages/[]/ownerId", model: "User", reason: "1 id(s) on this route in the recording run; the PostgreSQL value resolves to a User row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/usages", pointer: "/data/usages/[]/ownerLedgerTransactionId", model: "OwnerLedgerTransaction", reason: "1 id(s) on this route in the recording run; the PostgreSQL value resolves to a OwnerLedgerTransaction row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/usages", pointer: "/data/usages/[]/recordedBy/id", model: "User", reason: "5 id(s) on this route in the recording run; the PostgreSQL value resolves to a User row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/usages", pointer: "/data/usages/[]/recordedById", model: "User", reason: "5 id(s) on this route in the recording run; the PostgreSQL value resolves to a User row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/usages", pointer: "/data/usages/[]/unit/id", model: "Unit", reason: "2 id(s) on this route in the recording run; the PostgreSQL value resolves to a Unit row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/admin/inventory/items/:itemId/usages", pointer: "/data/usages/[]/unitId", model: "Unit", reason: "2 id(s) on this route in the recording run; the PostgreSQL value resolves to a Unit row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/categories", pointer: "/data/[]/companyId", model: "Company", reason: "14 id(s) on this route in the recording run; the PostgreSQL value resolves to a Company row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/categories", pointer: "/data/[]/id", model: "InventoryCategory", reason: "14 id(s) on this route in the recording run; the PostgreSQL value resolves to a InventoryCategory row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/categories/:categoryId", pointer: "/data/companyId", model: "Company", reason: "6 id(s) on this route in the recording run; the PostgreSQL value resolves to a Company row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/categories/:categoryId", pointer: "/data/id", model: "InventoryCategory", reason: "6 id(s) on this route in the recording run; the PostgreSQL value resolves to a InventoryCategory row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/batches", pointer: "/data/batches/[]/cashAndBankTransactionId", model: "AccountTransaction", reason: "6 id(s) on this route in the recording run; the PostgreSQL value resolves to a AccountTransaction row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/batches", pointer: "/data/batches/[]/companyId", model: "Company", reason: "12 id(s) on this route in the recording run; the PostgreSQL value resolves to a Company row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/batches", pointer: "/data/batches/[]/id", model: "StockBatch", reason: "12 id(s) on this route in the recording run; the PostgreSQL value resolves to a StockBatch row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/batches", pointer: "/data/batches/[]/itemId", model: "InventoryItem", reason: "12 id(s) on this route in the recording run; the PostgreSQL value resolves to a InventoryItem row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/batches", pointer: "/data/batches/[]/paidFromAccountId", model: "Account", reason: "6 id(s) on this route in the recording run; the PostgreSQL value resolves to a Account row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/batches", pointer: "/data/batches/[]/recordedById", model: "User", reason: "12 id(s) on this route in the recording run; the PostgreSQL value resolves to a User row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/batches", pointer: "/data/batches/[]/supplierId", model: "Supplier", reason: "6 id(s) on this route in the recording run; the PostgreSQL value resolves to a Supplier row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/history", pointer: "/data/rows/[]/batchId", model: "StockBatch", reason: "4 id(s) on this route in the recording run; the PostgreSQL value resolves to a StockBatch row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/history", pointer: "/data/rows/[]/batches/[]/batchId", model: "StockBatch", reason: "10 id(s) on this route in the recording run; the PostgreSQL value resolves to a StockBatch row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/history", pointer: "/data/rows/[]/maintenanceRequest/id", model: "MaintenanceRequest", reason: "2 id(s) on this route in the recording run; the PostgreSQL value resolves to a MaintenanceRequest row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/history", pointer: "/data/rows/[]/unit/id", model: "Unit", reason: "4 id(s) on this route in the recording run; the PostgreSQL value resolves to a Unit row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/history", pointer: "/data/rows/[]/user/id", model: "User", reason: "24 id(s) on this route in the recording run; the PostgreSQL value resolves to a User row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/usages", pointer: "/data/usages/[]/companyId", model: "Company", reason: "10 id(s) on this route in the recording run; the PostgreSQL value resolves to a Company row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/usages", pointer: "/data/usages/[]/id", model: "InventoryUsage", reason: "10 id(s) on this route in the recording run; the PostgreSQL value resolves to a InventoryUsage row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/usages", pointer: "/data/usages/[]/itemId", model: "InventoryItem", reason: "10 id(s) on this route in the recording run; the PostgreSQL value resolves to a InventoryItem row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/usages", pointer: "/data/usages/[]/maintenanceRequest/id", model: "MaintenanceRequest", reason: "2 id(s) on this route in the recording run; the PostgreSQL value resolves to a MaintenanceRequest row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/usages", pointer: "/data/usages/[]/maintenanceRequestId", model: "MaintenanceRequest", reason: "2 id(s) on this route in the recording run; the PostgreSQL value resolves to a MaintenanceRequest row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/usages", pointer: "/data/usages/[]/ownerId", model: "User", reason: "2 id(s) on this route in the recording run; the PostgreSQL value resolves to a User row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/usages", pointer: "/data/usages/[]/ownerLedgerTransactionId", model: "OwnerLedgerTransaction", reason: "2 id(s) on this route in the recording run; the PostgreSQL value resolves to a OwnerLedgerTransaction row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/usages", pointer: "/data/usages/[]/recordedBy/id", model: "User", reason: "10 id(s) on this route in the recording run; the PostgreSQL value resolves to a User row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/usages", pointer: "/data/usages/[]/recordedById", model: "User", reason: "10 id(s) on this route in the recording run; the PostgreSQL value resolves to a User row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/usages", pointer: "/data/usages/[]/unit/id", model: "Unit", reason: "4 id(s) on this route in the recording run; the PostgreSQL value resolves to a Unit row through legacy_id and equals the MongoDB id." },
  { kind: "resolve-id", route: "/api/v1/manager/inventory/items/:itemId/usages", pointer: "/data/usages/[]/unitId", model: "Unit", reason: "4 id(s) on this route in the recording run; the PostgreSQL value resolves to a Unit row through legacy_id and equals the MongoDB id." },
];

/** Money pointers of this lane's routes: TAGGED so a difference is reported as money, never normalised. */
export const INVENTORY_MONEY_POINTERS: Record<string, string> = {
  "/data/batches/[]/totalCost": "StockBatch.totalCost - MONEY (verdicts.json)",
  "/data/batches/[]/costPerUnit": "StockBatch.costPerUnit - RATE, a money price per unit",
  "/data/batches/[]/enteredCostPerUnit": "StockBatch.enteredCostPerUnit - RATE, a money price per unit",
  "/data/value": "the stock summary's value - MONEY derived from StockBatch costs",
  "/data/usages/[]/totalCost": "InventoryUsage.totalCost - MONEY (verdicts.json)",
  "/data/usages/[]/unitCost": "InventoryUsage.unitCost - RATE, a money price per unit",
  "/data/rows/[]/value": "a history row's value - MONEY derived from batch costs",
  "/data/rows/[]/costPerUnit": "a history row's cost per unit - RATE",
  "/data/rows/[]/newCostPerUnit": "StockAdjustment.newCostPerUnit - RATE",
  "/data/rows/[]/batches/[]/costPerUnit": "StockBatchDraw.costPerUnit - RATE",
  "/data/rows/[]/batches/[]/cost": "a draw's cost - MONEY derived from StockBatchDraw",
};
