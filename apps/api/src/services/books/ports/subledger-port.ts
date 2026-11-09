import type { Prisma } from "@prisma/client";

/**
 * The subledger port (P2-1, ADR-009, ADR-041(h)): what each Ledger Account
 * must agree with, worked out by the module that owns the records and handed
 * to the books by contract. The books call these for the Opening Balances
 * pre-fill, the health check and the Owed-to-Suppliers detail; they never
 * read the module's records themselves.
 *
 * Every shape here is owned by the books and holds only what the books use.
 * A module's own richer type is assignable to it (structural typing), so the
 * module keeps one implementation for its screens and for the books.
 *
 * A read with no registered provider throws: a missing module must be loud,
 * not a zero balance that the health check then believes.
 */

type Db = Prisma.TransactionClient;

export type StockKindForBooks = "SUPPLY" | "SHOP_PRODUCT";

/** The Stock valuation as the books read it: one row per item, and the totals by kind. */
export type StockValuationForBooks = {
  asOf: Date;
  items: {
    kind: StockKindForBooks;
    itemId: string;
    name: string;
    /** Σ quantity left, in the item's base unit. */
    quantity: number;
    value: number;
    costMissingQuantity: number;
  }[];
  totals: {
    value: number;
    byKind: Record<StockKindForBooks, number>;
  };
};

/** A Supplier Bill open at the start (Owed to Suppliers' detail). */
export type SupplierBillForBooks = {
  id: string;
  billNumber: string;
  description: string;
  supplierId: string;
  billDate: Date;
  totalAmount: number;
};

export type SupplierBillPaymentForBooks = { supplierBillId: string | null; amount: number; paidAt: Date };

/** What the stock area (Supplies, Shop Products' stock, Suppliers) tells the books. */
export type StockSubledger = {
  /** Stock value as of a date, item by item: the same rules as the Stock valuation report. Items never opened are not opened here. */
  valuationAsOf(db: Db, companyId: string, asOf: Date): Promise<StockValuationForBooks>;
  /** `balance` of every Supplier Bill not cancelled (Σ = the unpaid Supplier Bills part of Owed to Suppliers). */
  unpaidSupplierBillBalances(db: Db, companyId: string): Promise<number[]>;
  /** Supplier payouts (payments on no bill), not cancelled, optionally only those paid before a date. */
  supplierPayouts(db: Db, companyId: string, before?: Date): Promise<{ supplierId: string; amount: number }[]>;
  /** Supplier Bills dated before `start` and not cancelled, with every not-cancelled Supplier payment paid before `start`. */
  supplierBillsBefore(
    db: Db,
    companyId: string,
    start: Date,
  ): Promise<{ bills: SupplierBillForBooks[]; payments: SupplierBillPaymentForBooks[] }>;
  /** Supplier names by id, for the Opening Balances lines. */
  supplierNames(db: Db, companyId: string, supplierIds: string[]): Promise<Map<string, string>>;
};

/** What the shop area tells the books. */
export type ShopSubledger = {
  /** Each Tenant's Shop Account balance (owed on non-voided sales − payments), optionally for events before a date. Zero balances are left out. */
  accountBalances(db: Db, companyId: string, before?: Date): Promise<Map<string, number>>;
};

/** A salary advance paid out and not yet recovered. */
export type OutstandingSalaryAdvanceForBooks = { id: string; employeeId: string; remainingBalance: number; requestDate: Date };

/** What the hr area tells the books. */
export type HrSubledger = {
  /** Salary advances paid out and not yet recovered (APPROVED or PAID, remaining balance > 0). */
  outstandingSalaryAdvances(db: Db, companyId: string): Promise<OutstandingSalaryAdvanceForBooks[]>;
};

/** An in-house Utility Provider as the books need it: which Supplier stands behind it and at what buying rate. */
export type UtilityProviderForBooks = { id: string; supplierId: string | null; buyingRate: number | null };

/** A Bulk Utility Bill open at the start (Owed to Suppliers' detail). */
export type BulkUtilityBillForBooks = {
  id: string;
  utilityType: string;
  periodKey: string;
  reference: string | null;
  billDate: Date;
  totalAmount: number;
};

export type BulkUtilityBillPaymentForBooks = { bulkUtilityBillId: string; amount: number; paidAt: Date };

/** What the utility area tells the books. */
export type UtilitySubledger = {
  /** The Company's in-house Utility Providers (every one, with or without a Supplier). */
  providers(db: Db, companyId: string): Promise<UtilityProviderForBooks[]>;
  /** The providers behind these ids (the ones a given Invoice's Utility Charges name). */
  providersById(db: Db, providerIds: string[]): Promise<UtilityProviderForBooks[]>;
  /** `balance` of every Bulk Utility Bill not cancelled. */
  unpaidBulkBillBalances(db: Db, companyId: string): Promise<number[]>;
  /** Bulk Utility Bills dated before `start` and not cancelled, with every not-cancelled payment paid before `start`. */
  bulkBillsBefore(
    db: Db,
    companyId: string,
    start: Date,
  ): Promise<{ bills: BulkUtilityBillForBooks[]; payments: BulkUtilityBillPaymentForBooks[] }>;
};

type Registry = { stock?: StockSubledger; shop?: ShopSubledger; hr?: HrSubledger; utility?: UtilitySubledger };
const registry: Registry = {};

export function registerStockSubledger(impl: StockSubledger): void {
  registry.stock = impl;
}
export function registerShopSubledger(impl: ShopSubledger): void {
  registry.shop = impl;
}
export function registerHrSubledger(impl: HrSubledger): void {
  registry.hr = impl;
}
export function registerUtilitySubledger(impl: UtilitySubledger): void {
  registry.utility = impl;
}

function required<K extends keyof Registry>(area: K): NonNullable<Registry[K]> {
  const impl = registry[area];
  if (!impl) {
    throw new Error(
      `Books: no ${area} subledger registered. Register the module ports (src/routes/books-module-ports.ts) before reading the subledgers.`,
    );
  }
  return impl;
}

export const stockSubledger = (): StockSubledger => required("stock");
export const shopSubledger = (): ShopSubledger => required("shop");
export const hrSubledger = (): HrSubledger => required("hr");
export const utilitySubledger = (): UtilitySubledger => required("utility");

/** Tests only: forget every subledger. */
export function resetSubledgersForTests(): void {
  delete registry.stock;
  delete registry.shop;
  delete registry.hr;
  delete registry.utility;
}
