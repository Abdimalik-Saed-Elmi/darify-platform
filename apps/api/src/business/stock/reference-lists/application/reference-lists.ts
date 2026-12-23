/**
 * THE STOCK AREA'S REFERENCE LISTS ON NESTJS (issue #189, P2-14): a Company's Units of Measure, its Suppliers and its
 * inventory (supply) categories - the ports the controllers call, which the module binds to its Prisma infrastructure.
 *
 * Phase 2 preserves Express behaviour: each handler's checks, in their order, are the presentation layer's (it is where
 * the Express handlers made them); every database call they made is one call of these ports. The Units of Measure and
 * Supplier ports are the very service functions UnitsOfMeasureController and SupplierController called
 * (src/services/stock/units-of-measure.service.ts, src/services/supplier/supplier.service.ts - ensureStockSetup and the
 * name rules included), so nothing about them is re-implemented here.
 */

/** A row as the handlers answered it (the database's own columns, plus a count where the read adds one). */
export type ReferenceRow = { id: string; name: string; isActive: boolean } & Record<string, unknown>;

export interface UnitsOfMeasurePort {
  /** listUnitsOfMeasure: ensureStockSetup first (once per Company per process), then the seeded order. */
  list(companyId: string, options: { includeInactive: boolean }): Promise<ReferenceRow[]>;
  /** createUnitOfMeasure: ensureStockSetup, normalizeUnitName, the case-blind duplicate check, then the row. Throws StockRuleError. */
  create(companyId: string, rawName: unknown): Promise<ReferenceRow>;
  /** setUnitOfMeasureActive: the Company's unit by id or StockRuleError("Unit of Measure not found"), then the flag. */
  setActive(companyId: string, unitId: string, isActive: boolean): Promise<ReferenceRow>;
}

export interface SuppliersPort {
  /** listSuppliers: the Company's, active unless asked, name or phone containing the search (insensitive), by name, 500 at most. */
  list(companyId: string, options: { search?: string; includeInactive: boolean }): Promise<ReferenceRow[]>;
  /** createSupplier: planSupplier, the case-blind name check, then the row. Throws SupplierRuleError. */
  create(companyId: string, input: Record<string, unknown>): Promise<ReferenceRow>;
  /** updateSupplier: the Company's supplier or SupplierRuleError("Supplier not found"), planSupplier over the stored fields, the name check on a new name. */
  update(companyId: string, supplierId: string, input: Record<string, unknown>): Promise<ReferenceRow>;
}

/** A list or lookup filter, built by the handler exactly as the Express handler built its Prisma `where`. */
export type CategoryWhere = Record<string, unknown>;

export interface InventoryCategoriesPort {
  /** findMany(where) by name, each with itemCount (its items, deleted ones included - the Express `_count`). */
  list(where: CategoryWhere): Promise<ReferenceRow[]>;
  /** findFirst(where) with itemCount, or null. */
  findOneWithCount(where: CategoryWhere): Promise<ReferenceRow | null>;
  /** findFirst(where) with no relation: the row an edit or a delete starts from. */
  findOne(where: CategoryWhere): Promise<ReferenceRow | null>;
  create(data: { name: string; description: string | null; companyId: string }): Promise<ReferenceRow>;
  update(categoryId: string, data: Record<string, unknown>): Promise<ReferenceRow>;
  /** The live supplies in the category (inventoryItem.count, isDeleted false). */
  countLiveItems(categoryId: string): Promise<number>;
  /** isDeleted true, isActive false: categories are never removed. */
  markDeleted(categoryId: string): Promise<void>;
}

export const UNITS_OF_MEASURE = Symbol("UNITS_OF_MEASURE");
export const SUPPLIERS = Symbol("SUPPLIERS");
export const INVENTORY_CATEGORIES = Symbol("INVENTORY_CATEGORIES");
