import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { JOURNAL_SOURCE } from "../posting-plans";
import { describeSources, sourceKey } from "./source-port";
import { pmSubledger, stockSubledger } from "./subledger-port";

/**
 * What each area says about the records behind its Journal Entries, pinned
 * against a fake database (P2-1 slice 7a; criterion 5 edits A1 to A9). The
 * expected values are what the books' own reads produced before the move.
 */

registerBooksModulePorts();

const C = "c1";
const ref = (type: string, id: string) => ({ type, id });
const key = (type: string, id: string) => sourceKey({ type, id });

function seeded() {
  // Schema-aware, so the Tenant's `user` relation (A6) resolves through `userId`, as in module-switch-proof.test.ts.
  const db = new FakePrisma({ schema: true });
  db.seed("company", { id: C, currency: "USD" });
  db.seed("user", { id: "login1", name: "  Login Name ", phone: "U-555" });
  db.seed("tenant", { id: "t1", companyId: C, userId: "login1", displayName: "Display One", contactPhone: "C-111", isDeleted: false });
  db.seed("tenant", { id: "t2", companyId: C, displayName: "  ", contactPhone: "C-222", isDeleted: false });
  db.seed("tenant", { id: "t3", companyId: C, displayName: "Third", contactPhone: null, isDeleted: false });
  db.seed("invoice", { id: "i1", companyId: C, tenantId: "t1", unitId: "u1", invoiceNumber: "INV-1", invoiceDate: new Date("2026-10-01T00:00:00Z"), dueDate: new Date("2026-10-05T00:00:00Z"), totalAmount: 1, balance: 1, rentAmount: 1, includesSecurityDeposit: false, isDeleted: false, status: "PENDING" });
  db.seed("financialPayment", { id: "p1", companyId: C, invoiceId: "i1", tenantId: "t2", amount: 1, paidAt: new Date("2026-10-02T00:00:00Z"), accountId: "cash", receiptNumber: "R-1", isDeleted: false, status: "PAID" });
  // Referenced only as what a refund kept (A1): found through the PAYMENT_REFUND_KEPT ids, or not at all.
  db.seed("financialPayment", { id: "p2", companyId: C, invoiceId: "i1", tenantId: "t3", amount: 1, paidAt: new Date("2026-10-03T00:00:00Z"), accountId: "cash", receiptNumber: "R-2", isDeleted: false, status: "REFUNDED" });
  // A Lease with two Tenants: the first row is the Lease's Tenant for the books.
  db.seed("leaseTenant", { id: "lt1", leaseId: "l1", tenantId: "t1" });
  db.seed("leaseTenant", { id: "lt2", leaseId: "l1", tenantId: "t3" });
  db.seed("ownerLedgerTransaction", { id: "olt1", companyId: C, ownerId: "owner1", type: "OWNER_TOP_UP", amount: 20, isDeleted: false });
  db.seed("ownerInvoicePayment", { id: "oip1", companyId: C, ownerInvoiceId: "oi1", ownerId: "owner1", amount: 5, paidAt: new Date(), isCancelled: false, receiptNumber: "OR-1", source: "ACCOUNT" });
  db.seed("payroll", { id: "pr1", companyId: C });
  db.seed("payrollLine", { id: "pl1", payrollId: "pr1", status: "PAID", netSalary: 100 });
  db.seed("stockBatch", { id: "b1", companyId: C, itemId: "item-shop", itemKind: "SHOP_PRODUCT", source: "STOCK_IN", quantityReceived: 1, quantityLeft: 1, costPerUnit: 1, totalCost: 1, costMissing: false, receivedAt: new Date() });
  db.seed("inventoryUsage", { id: "use1", companyId: C, itemId: "item-supply", quantity: 1 });
  db.seed("stockAdjustment", { id: "adj1", companyId: C, itemId: "item-shop", itemKind: "SHOP_PRODUCT", quantity: 1 });
  db.seed("posTenantPayment", { id: "sp1", companyId: C, tenantId: "t3", amount: 2 });
  db.seed("bulkUtilityBillPayment", { id: "bbp1", companyId: C, bulkUtilityBillId: "bill1", amount: 3, paidAt: new Date(), isCancelled: false });
  db.seed("supplier", { id: "s1", companyId: C, name: "Blue Sky Energy", phone: "S-999", isActive: true });
  db.seed("supplier", { id: "s2", companyId: C, name: "No Phone Ltd", phone: null, isActive: true });
  return db;
}

describe("the source describers", () => {
  it("pm: an Invoice, a Payment and what a refund kept name their Tenant (A1); a Lease names its FIRST Tenant (A2); Owner money names the Owner and an Owner Invoice Payment its Owner Invoice (A3)", async () => {
    const db = seeded();
    const out = await describeSources(db.direct, [
      ref(JOURNAL_SOURCE.INVOICE, "i1"),
      ref(JOURNAL_SOURCE.PAYMENT, "p1"),
      ref(JOURNAL_SOURCE.PAYMENT_REFUND_KEPT, "p2"),
      ref(JOURNAL_SOURCE.DEPOSIT_SETTLEMENT, "l1"),
      ref(JOURNAL_SOURCE.SECURITY_DEPOSIT_REFUND, "l1"),
      ref(JOURNAL_SOURCE.OWNER_TOP_UP, "olt1"),
      ref(JOURNAL_SOURCE.OWNER_PAYOUT, "olt1"),
      ref(JOURNAL_SOURCE.OWNER_INVOICE_PAYMENT, "oip1"),
      ref(JOURNAL_SOURCE.INVOICE, "missing"),
    ]);
    expect(out.get(key(JOURNAL_SOURCE.INVOICE, "i1"))).toEqual({ tenantId: "t1" });
    expect(out.get(key(JOURNAL_SOURCE.PAYMENT, "p1"))).toEqual({ tenantId: "t2" });
    expect(out.get(key(JOURNAL_SOURCE.PAYMENT_REFUND_KEPT, "p2"))).toEqual({ tenantId: "t3" });
    expect(out.get(key(JOURNAL_SOURCE.DEPOSIT_SETTLEMENT, "l1"))).toEqual({ tenantId: "t1" });
    expect(out.get(key(JOURNAL_SOURCE.SECURITY_DEPOSIT_REFUND, "l1"))).toEqual({ tenantId: "t1" });
    expect(out.get(key(JOURNAL_SOURCE.OWNER_TOP_UP, "olt1"))).toEqual({ parentId: "owner1" });
    expect(out.get(key(JOURNAL_SOURCE.OWNER_PAYOUT, "olt1"))).toEqual({ parentId: "owner1" });
    expect(out.get(key(JOURNAL_SOURCE.OWNER_INVOICE_PAYMENT, "oip1"))).toEqual({ parentId: "oi1" });
    expect(out.has(key(JOURNAL_SOURCE.INVOICE, "missing"))).toBe(false);
  });

  it("hr: a salary line and its advance recovery name the Payroll, not the line (A8)", async () => {
    const db = seeded();
    const out = await describeSources(db.direct, [ref(JOURNAL_SOURCE.PAYROLL_LINE, "pl1"), ref(JOURNAL_SOURCE.ADVANCE_RECOVERY, "pl1")]);
    expect(out.get(key(JOURNAL_SOURCE.PAYROLL_LINE, "pl1"))).toEqual({ parentId: "pr1" });
    expect(out.get(key(JOURNAL_SOURCE.ADVANCE_RECOVERY, "pl1"))).toEqual({ parentId: "pr1" });
  });

  it("stock: a batch and an adjustment carry their item and its kind; a Supply usage is always SUPPLY (A4)", async () => {
    const db = seeded();
    const out = await describeSources(db.direct, [
      ref(JOURNAL_SOURCE.STOCK_IN, "b1"),
      ref(JOURNAL_SOURCE.STOCK_OPENING, "b1"),
      ref(JOURNAL_SOURCE.SUPPLY_USAGE, "use1"),
      ref(JOURNAL_SOURCE.STOCK_ADJUSTMENT, "adj1"),
    ]);
    expect(out.get(key(JOURNAL_SOURCE.STOCK_IN, "b1"))).toEqual({ parentId: "item-shop", itemKind: "SHOP_PRODUCT" });
    expect(out.get(key(JOURNAL_SOURCE.STOCK_OPENING, "b1"))).toEqual({ parentId: "item-shop", itemKind: "SHOP_PRODUCT" });
    expect(out.get(key(JOURNAL_SOURCE.SUPPLY_USAGE, "use1"))).toEqual({ parentId: "item-supply", itemKind: "SUPPLY" });
    expect(out.get(key(JOURNAL_SOURCE.STOCK_ADJUSTMENT, "adj1"))).toEqual({ parentId: "item-shop", itemKind: "SHOP_PRODUCT" });
  });

  it("shop: a Shop Account payment names its Tenant as the parent, not as the Tenant (A9); utility: a bill payment names its bill", async () => {
    const db = seeded();
    const out = await describeSources(db.direct, [ref(JOURNAL_SOURCE.SHOP_ACCOUNT_PAYMENT, "sp1"), ref(JOURNAL_SOURCE.BULK_UTILITY_BILL_PAYMENT, "bbp1")]);
    expect(out.get(key(JOURNAL_SOURCE.SHOP_ACCOUNT_PAYMENT, "sp1"))).toEqual({ parentId: "t3" });
    expect(out.get(key(JOURNAL_SOURCE.BULK_UTILITY_BILL_PAYMENT, "bbp1"))).toEqual({ parentId: "bill1" });
  });
});

describe("the party contacts", () => {
  it("stock: Supplier name and phone, phone null when none (A5)", async () => {
    const db = seeded();
    expect(await stockSubledger().supplierContacts(db.direct, ["s1", "s2", "nobody"])).toEqual(
      new Map([
        ["s1", { name: "Blue Sky Energy", phone: "S-999" }],
        ["s2", { name: "No Phone Ltd", phone: null }],
      ]),
    );
  });

  it("pm: the login's trimmed name else the display name else null; phone is the login's else the profile's; contactPhone is the profile's alone (A6)", async () => {
    const db = seeded();
    const out = await pmSubledger().tenantContacts(db.direct, ["t1", "t2", "t3"]);
    expect(out.get("t1")).toEqual({ name: "Login Name", phone: "U-555", contactPhone: "C-111" });
    expect(out.get("t2")).toEqual({ name: null, phone: "C-222", contactPhone: "C-222" });
    expect(out.get("t3")).toEqual({ name: "Third", phone: null, contactPhone: null });
    expect(await pmSubledger().tenantNames(db.direct, ["t1", "t2", "t3"])).toEqual(new Map([["t1", "Display One"], ["t2", "  "], ["t3", "Third"]]));
  });
});
