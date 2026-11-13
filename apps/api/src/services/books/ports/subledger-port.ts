import type { Prisma } from "@prisma/client";
import type { ChargeAmounts } from "../charge-heads";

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
  /** Supplier name and phone by id, for the accounting screens' party labels. */
  supplierContacts(db: Db, supplierIds: string[]): Promise<Map<string, { name: string; phone: string | null }>>;
  /**
   * Open the items from before Stock Batches that were never touched: the stock area writes
   * each one's opening batch (and its Journal Entry), one transaction per item on the app's
   * own client, so every reader of stock value counts them (R9-27 (a); was the books' import
   * of `openLegacyStockItems`). The books call it where they called that: before the Opening
   * Balances are shown or confirmed, and before the health check. Those are GET requests that
   * write; removing that is a named Phase 1 item (ADR-034 class), not this port's.
   */
  openLegacyItems(companyId: string, kinds?: StockKindForBooks[]): Promise<void>;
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
  /** Staff names by id, for the Opening Balances lines. */
  employeeNames(db: Db, employeeIds: string[]): Promise<Map<string, string>>;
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

/** A rent Invoice as the books read it: its charge heads, already worked out by pm from the Invoice's fields. */
export type RentInvoiceForBooks = {
  id: string;
  invoiceNumber: string;
  tenantId: string;
  unitId: string;
  buildingId: string | null;
  leaseId: string | null;
  invoiceDate: Date;
  dueDate: Date;
  charges: ChargeAmounts;
};

/**
 * A rent Payment as the books read it. `charges` is the Payment's split across
 * its Invoice's charge heads as pm records it: the stored split, or for a legacy
 * Payment rent first against what the earlier Payments (in paid order) left; a
 * Payment with no Invoice is all rent.
 */
export type RentPaymentForBooks = {
  id: string;
  invoiceId: string | null;
  leaseId: string | null;
  amount: number;
  paidAt: Date;
  receiptNumber: string;
  fromSecurityDeposit: boolean | null;
  charges: ChargeAmounts;
};

/** An Owner Invoice open at the start (Owner Receivable's detail). */
export type OwnerInvoiceForBooks = { id: string; invoiceNumber: string; ownerId: string; invoiceDate: Date; totalAmount: number };

export type OwnerInvoicePaymentForBooks = { ownerInvoiceId: string; amount: number; paidAt: Date };

/** What a Lease settled of its Security Deposit (deductions, refund) and when it ended. */
export type LeaseDepositSettlementForBooks = {
  id: string;
  terminatedAt: Date | null;
  moveOutDate: Date | null;
  depositDeductionCleaning: number | null;
  depositDeductionDamages: number | null;
  depositDeductionOther: number | null;
  refundDate: Date | null;
  refundAmount: number | null;
};

/** A Supplier's utility share on pm's Invoices: on Invoices Tenants have not paid, and what their Payments collected. */
export type SupplierUtilityCollectionForBooks = { uncollected: number; collected: number };

/** What the pm area (rent Invoices and Payments, the Owner Ledger, Owner Invoices, Leases, Tenants) tells the books. */
export type PmSubledger = {
  /** Each Owner's Owner Ledger balance (money held for them), optionally from rows before a date. */
  ownerLedgerBalances(db: Db, companyId: string, before?: Date): Promise<Map<string, number>>;
  /** `balance` of every issued, not cancelled Invoice (Σ = Tenant Receivable). */
  unpaidInvoiceBalances(db: Db, companyId: string): Promise<number[]>;
  /** `balance` of every not cancelled Owner Invoice (Σ = Owner Receivable). */
  unpaidOwnerInvoiceBalances(db: Db, companyId: string): Promise<number[]>;
  /** Every issued, not cancelled Invoice with every active Payment on it (split in paid order). */
  openInvoices(db: Db, companyId: string): Promise<{ invoices: RentInvoiceForBooks[]; payments: RentPaymentForBooks[] }>;
  /**
   * For the Opening Balances: issued, not cancelled Invoices dated before `start`
   * and on or after it, and every active Payment paid before it (each split in
   * paid order among the Payments before the start on its Invoice).
   */
  rentDocumentsAtStart(
    db: Db,
    companyId: string,
    start: Date,
  ): Promise<{ invoicesBefore: RentInvoiceForBooks[]; invoicesOnOrAfter: RentInvoiceForBooks[]; paymentsBefore: RentPaymentForBooks[] }>;
  /** Owner Invoices dated before `start` and not cancelled, with every not-cancelled Owner Invoice Payment paid before `start`. */
  ownerInvoicesBefore(
    db: Db,
    companyId: string,
    start: Date,
  ): Promise<{ invoices: OwnerInvoiceForBooks[]; payments: OwnerInvoicePaymentForBooks[] }>;
  /** The Leases behind these ids, as far as their Security Deposit settlement goes. */
  leaseDepositSettlements(db: Db, companyId: string, leaseIds: string[]): Promise<LeaseDepositSettlementForBooks[]>;
  /** Tenant names by id, for the Opening Balances lines. */
  tenantNames(db: Db, tenantIds: string[]): Promise<Map<string, string>>;
  /**
   * Tenant name and phone by id (the login's first, then the profile's; `contactPhone` is
   * the profile's alone), for Tenant Receivable by Tenant and the accounting screens.
   */
  tenantContacts(
    db: Db,
    tenantIds: string[],
  ): Promise<Map<string, { name: string | null; phone: string | null; contactPhone: string | null }>>;
  /**
   * Each Supplier's utility side on pm's Invoices, worked out from the records:
   * its share on every Invoice carrying one of the Company's in-house Utility
   * Providers' charges, and what Tenants' Payments collected of it. With
   * `before`: Payments before it, Invoices dated before it.
   */
  supplierUtilityCollections(db: Db, companyId: string, before?: Date): Promise<Map<string, SupplierUtilityCollectionForBooks>>;
  /**
   * The Company's Expense Categories that are not deleted, each with the Ledger Account it is
   * linked to (null when not linked yet), in the order pm lists them. For the names shown beside
   * an expense Ledger Account on the Expenses report (R9-27 (a): the one books -> pm read that
   * mapping `accounting-reports.service.ts` to books surfaced). A read only: the link itself, and
   * which account an Expense posts to, are R9-24's and are not touched by this method.
   */
  expenseCategoryNames(db: Db, companyId: string): Promise<{ name: string; ledgerAccountId: string | null }[]>;
};

type Registry = { stock?: StockSubledger; shop?: ShopSubledger; hr?: HrSubledger; utility?: UtilitySubledger; pm?: PmSubledger };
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
export function registerPmSubledger(impl: PmSubledger): void {
  registry.pm = impl;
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
export const pmSubledger = (): PmSubledger => required("pm");

/** Tests only: forget every subledger. */
export function resetSubledgersForTests(): void {
  delete registry.stock;
  delete registry.shop;
  delete registry.hr;
  delete registry.utility;
  delete registry.pm;
}
