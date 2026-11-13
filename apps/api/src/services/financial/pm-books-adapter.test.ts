import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { emptyCharges as emptyHeads, sumCharges, totalOfCharges } from "@/services/books/charge-heads";
import { pmSubledger } from "@/services/books/ports/subledger-port";
import { unpaidInvoicesTotal } from "@/services/books/books-subledgers.service";
import { getExpensesBreakdownReport } from "@/services/report/accounting-reports.service";
import { allocatePaymentsChronologically, emptyCharges, invoiceChargeAmounts, storedPaymentCharges, type ChargeAmounts } from "./charges";

/**
 * Behaviour pins on the pm reads the books hand to the port (P2-1 criterion 5,
 * the non-author's uncaught edits E3a, E4a, E4b, E9a, E9b). Each test names
 * the edit it fails on.
 */

registerBooksModulePorts();

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const ch = (c: Partial<ChargeAmounts>): ChargeAmounts => ({ ...emptyCharges(), ...c });

function setup() {
  const db = new FakePrisma();
  db.defaults.financialPayment = { isDeleted: false, status: "PAID", receiptNumber: "R", fromSecurityDeposit: false, accountId: "cash" };
  db.defaults.invoice = { isDeleted: false, status: "PENDING", tenantId: "t1", unitId: "u1", buildingId: "b1", includesSecurityDeposit: false, securityDepositAmount: null, dueDate: day("2026-10-05") };
  db.seed("company", { id: C, currency: "USD" });
  return db;
}

describe("E3a: a Payment's split is rent first against what the EARLIER Payments left, accumulated", () => {
  // Rent 300 + water 40; three legacy Payments (no stored split): 100, 100, 140. The third pays the
  // last 100 of rent and the 40 of water. If the allocation forgot to accumulate the earlier splits
  // (prior = split instead of prior = sumCharges(prior, split)), the third would see 200 of rent still
  // owed and put all 140 on rent.
  const invoice = { id: "i1", companyId: C, invoiceNumber: "INV-1", invoiceDate: day("2026-10-01"), rentAmount: 300, waterAmount: 40, totalAmount: 340, balance: 0, periodStartDate: day("2026-10-01") };
  const payments = [
    { id: "p1", companyId: C, invoiceId: "i1", amount: 100, paidAt: day("2026-10-02"), createdAt: day("2026-10-02") },
    { id: "p2", companyId: C, invoiceId: "i1", amount: 100, paidAt: day("2026-10-03"), createdAt: day("2026-10-03") },
    { id: "p3", companyId: C, invoiceId: "i1", amount: 140, paidAt: day("2026-10-04"), createdAt: day("2026-10-04") },
  ];

  it("directly (charges.ts)", () => {
    const splits = allocatePaymentsChronologically(invoiceChargeAmounts({ ...invoice, includesSecurityDeposit: false, securityDepositAmount: null }), payments);
    expect(splits.get("p1")).toEqual(ch({ RENT: 100 }));
    expect(splits.get("p2")).toEqual(ch({ RENT: 100 }));
    expect(splits.get("p3")).toEqual(ch({ RENT: 100, WATER: 40 }));
  });

  it("through the port (openInvoices hands the books each Payment's split)", async () => {
    const db = setup();
    db.seed("invoice", invoice);
    for (const p of payments) db.seed("financialPayment", p);
    const { invoices, payments: out } = await pmSubledger().openInvoices(db.direct, C);
    expect(invoices.map((i) => i.charges)).toEqual([ch({ RENT: 300, WATER: 40 })]);
    expect(Object.fromEntries(out.map((p) => [p.id, p.charges]))).toEqual({ p1: ch({ RENT: 100 }), p2: ch({ RENT: 100 }), p3: ch({ RENT: 100, WATER: 40 }) });
  });
});

describe("E4a: the Payments behind the open Invoices are the active ones only", () => {
  it("a deleted Payment and a refunded Payment are left out; a cancelled Invoice is left out with its Payments", async () => {
    const db = setup();
    db.seed("invoice", { id: "i1", companyId: C, invoiceNumber: "INV-1", invoiceDate: day("2026-10-01"), rentAmount: 300, totalAmount: 300, balance: 100, periodStartDate: day("2026-10-01") });
    db.seed("invoice", { id: "i9", companyId: C, invoiceNumber: "INV-9", invoiceDate: day("2026-10-01"), rentAmount: 50, totalAmount: 50, balance: 50, status: "CANCELLED", periodStartDate: day("2026-10-01") });
    db.seed("financialPayment", { id: "live", companyId: C, invoiceId: "i1", amount: 100, paidAt: day("2026-10-02"), createdAt: day("2026-10-02") });
    db.seed("financialPayment", { id: "deleted", companyId: C, invoiceId: "i1", amount: 100, paidAt: day("2026-10-03"), createdAt: day("2026-10-03"), isDeleted: true });
    db.seed("financialPayment", { id: "refunded", companyId: C, invoiceId: "i1", amount: 100, paidAt: day("2026-10-04"), createdAt: day("2026-10-04"), status: "REFUNDED" });
    db.seed("financialPayment", { id: "on-cancelled", companyId: C, invoiceId: "i9", amount: 50, paidAt: day("2026-10-04"), createdAt: day("2026-10-04") });
    const { invoices, payments } = await pmSubledger().openInvoices(db.direct, C);
    expect(invoices.map((i) => i.id)).toEqual(["i1"]);
    expect(payments.map((p) => p.id)).toEqual(["live"]);
  });
});

describe("E4b: the Opening Balances take Payments paid BEFORE the start, and Invoices dated before it", () => {
  it("a Payment at the exact start instant is not before it; an Invoice dated the start is on or after it", async () => {
    const db = setup();
    const start = day("2026-10-01");
    db.seed("invoice", { id: "before", companyId: C, invoiceNumber: "INV-B", invoiceDate: new Date(start.getTime() - 1), rentAmount: 100, totalAmount: 100, balance: 100, periodStartDate: start });
    db.seed("invoice", { id: "at", companyId: C, invoiceNumber: "INV-A", invoiceDate: start, rentAmount: 100, totalAmount: 100, balance: 100, periodStartDate: start });
    db.seed("financialPayment", { id: "just-before", companyId: C, invoiceId: "before", amount: 10, paidAt: new Date(start.getTime() - 1), createdAt: start });
    db.seed("financialPayment", { id: "at-start", companyId: C, invoiceId: "before", amount: 10, paidAt: start, createdAt: start });
    const out = await pmSubledger().rentDocumentsAtStart(db.direct, C, start);
    expect(out.invoicesBefore.map((i) => i.id)).toEqual(["before"]);
    expect(out.invoicesOnOrAfter.map((i) => i.id)).toEqual(["at"]);
    expect(out.paymentsBefore.map((p) => p.id)).toEqual(["just-before"]);
  });
});

describe("E9a: the books' charge-head sums and pm's charge arithmetic round the same way, to the nearest cent", () => {
  it("0.125 + 0.001 is 0.13 on both sides (truncation would give 0.12)", () => {
    expect(sumCharges({ ...emptyHeads(), RENT: 0.125 }, { ...emptyHeads(), RENT: 0.001 }).RENT).toBe(0.13);
    expect(totalOfCharges({ ...emptyHeads(), RENT: 0.126 })).toBe(0.13);
    expect(invoiceChargeAmounts({ includesSecurityDeposit: false, rentAmount: 0.126, securityDepositAmount: null, totalAmount: 0.126 }).RENT).toBe(0.13);
    expect(storedPaymentCharges({ amount: 0.126, allocatedRent: 0.126, allocatedDeposit: 0 })!.RENT).toBe(0.13);
    // and the same value from both sides for the same input
    expect(sumCharges(emptyHeads(), { ...emptyHeads(), RENT: 0.126 }).RENT).toBe(invoiceChargeAmounts({ includesSecurityDeposit: false, rentAmount: 0.126, securityDepositAmount: null, totalAmount: 0.126 }).RENT);
  });
});

describe("E9b: the books sum balances cent by cent", () => {
  it("three Invoices with a balance of 0.015 each are 0.06 unpaid (each rounds to two cents first: 1.5 rounds up); summed first, 0.045 would round to 0.05", async () => {
    const db = setup();
    for (const id of ["a", "b", "c"]) {
      db.seed("invoice", { id, companyId: C, invoiceNumber: id, invoiceDate: day("2026-10-01"), rentAmount: 1, totalAmount: 1, balance: 0.015, periodStartDate: day("2026-10-01") });
    }
    expect(await unpaidInvoicesTotal(db.direct, C)).toBe(0.06);
  });
});

describe("R9-27 (Brief 17): the Expenses report's category names come from pm through the port", () => {
  const seedCategories = (db: FakePrisma) => {
    db.seed("expenseCategory", { id: "k1", companyId: C, name: "Repairs", ledgerAccountId: "la-repairs", isDeleted: false, isActive: true });
    db.seed("expenseCategory", { id: "k2", companyId: C, name: "Plumbing", ledgerAccountId: "la-repairs", isDeleted: false, isActive: true });
    db.seed("expenseCategory", { id: "k3", companyId: C, name: "Not linked yet", ledgerAccountId: null, isDeleted: false, isActive: true });
    db.seed("expenseCategory", { id: "k4", companyId: C, name: "Deleted", ledgerAccountId: "la-office", isDeleted: true, isActive: false });
    db.seed("expenseCategory", { id: "k5", companyId: "c2", name: "Another Company's", ledgerAccountId: "la-repairs", isDeleted: false, isActive: true });
  };

  it("expenseCategoryNames: the Company's categories that are not deleted, each with its Ledger Account or null; nothing is written", async () => {
    const db = setup();
    seedCategories(db);
    const before = JSON.stringify(db.all("expenseCategory"));
    const rows = await pmSubledger().expenseCategoryNames(db.direct, C);
    expect(rows).toEqual([
      { name: "Repairs", ledgerAccountId: "la-repairs" },
      { name: "Plumbing", ledgerAccountId: "la-repairs" },
      { name: "Not linked yet", ledgerAccountId: null },
    ]);
    expect(JSON.stringify(db.all("expenseCategory"))).toBe(before);
  });

  it("the Expenses report names an expense Ledger Account by its categories, sorted, as it did when the books read them", async () => {
    const db = setup();
    seedCategories(db);
    db.seed("ledgerAccount", { id: "la-repairs", companyId: C, kind: "EXPENSE", name: "Repairs & Maintenance", code: "5100", systemKey: "REPAIRS_MAINTENANCE", cashAndBankAccountId: null });
    db.seed("journalEntry", { id: "je1", companyId: C, reversedAt: null, reversalOfId: null, sourceType: "EXPENSE" });
    db.seed("journalLine", { id: "jl1", companyId: C, journalEntryId: "je1", ledgerAccountId: "la-repairs", buildingId: null, debit: 75, credit: 0, date: day("2026-10-10") });
    const report = await getExpensesBreakdownReport(db.direct, C, { from: day("2026-10-01"), to: day("2026-10-31") });
    // Both linked names, in name order, on the one account that has expense lines; never another Company's.
    expect(report.total).toBe(75);
    expect(report.byCategory).toEqual([expect.objectContaining({ ledgerAccountId: "la-repairs", name: "Repairs & Maintenance", categoryNames: ["Plumbing", "Repairs"], amount: 75 })]);
    const text = JSON.stringify(report);
    expect(text).not.toContain("Another Company's");
    expect(text).not.toContain("Not linked yet");
  });
});
