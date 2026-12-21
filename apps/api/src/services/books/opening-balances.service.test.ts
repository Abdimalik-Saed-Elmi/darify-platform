import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import {
  postCashAndBank,
  withCashAndBankTransaction,
} from "@/services/financial/cash-and-bank-posting.service";
import { planPaymentEntries } from "@/services/financial/cash-and-bank-rules";
import { emptyCharges } from "@/services/financial/charges";
import { setMissingBatchCost } from "@/services/stock/stock.service";
import {
  getBalanceSheetReport,
  getBooksHealthCheck,
  getProfitAndLossReport,
  getTrialBalanceReport,
} from "@/services/report/accounting-reports.service";
import { ensureChartOfAccounts } from "./books.service";
import { normalizeJournalLines } from "./journal-rules";
import {
  confirmOpeningBalances,
  gatherOpeningLines,
  getOpeningBalances,
  reopenOpeningBalances,
} from "./opening-balances.service";
import { recordOwnerPayout } from "@/services/financial/owner-money.service";
import { postCashAndBankOpening } from "./event-postings.service";
import { recordPaymentInBooks, syncInvoiceBooks } from "@/services/financial/rent-postings.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";
import { booksStartInstant } from "./journal-rules";

// The books read stock and shop through their module ports (P2-1); plug them in as the app does.
registerBooksModulePorts();

const C = "c1";
const start = new Date("2026-10-01T00:00:00Z");
// Brief 15 A (R10-G3(a)): the stored Books Start Date is a date label; the books open, and the opening
// entries are dated, at the Company's midnight on it (no Company row here: the Africa/Mogadishu guard).
const opensAt = booksStartInstant(start, "Africa/Mogadishu");
const day = (d: string, h = 9) => new Date(`${d}T${String(h).padStart(2, "0")}:00:00Z`);

async function setup() {
  const db = new FakePrisma();
  db.defaults.expenseCategory = { isActive: true, isDeleted: false };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.defaults.financialPayment = { isDeleted: false, status: "PAID" };
  db.seed("company", { id: C, currency: "USD" });
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 1000, isDeleted: false, isActive: true });
  db.seed("accountTransaction", { companyId: C, accountId: "cash", type: "CREDIT", amount: 1000, createdAt: day("2026-08-01") });
  db.seed("user", { id: "o1", companyId: C, name: "Faadumo", isDeleted: false, updatedAt: day("2026-08-01") });
  db.seed("tenant", { id: "t1", companyId: C, displayName: "Amina", isDeleted: false });
  db.seed("employee", { id: "e1", companyId: C, fullName: "Cali" });
  db.seed("building", { id: "b1", companyId: C, name: "Tower A" });
  db.seed("ownership", { companyId: C, unitId: "u1", ownerId: "o1", isDeleted: false, isActive: true, startDate: day("2025-01-01") });
  // Phase 0 step 8: the fee comes from the Unit's open Management Mandate.
  db.seed("managementMandate", { id: "m1", companyId: C, unitId: "u1", ownershipId: null, startDate: day("2025-01-01"), endDate: null, isActive: true, isDeleted: false, origin: "RECORDED", feesAreAssumed: false, periodApportionment: "WHOLE_PERIOD" });
  db.seed("unitFeeSettings", { companyId: C, unitId: "u1", mandateId: "m1", serviceFeeType: "PERCENTAGE", serviceFeeValue: 10, additionalFees: [], isDeleted: false });
  db.seed("booksSettings", { companyId: C, booksStartDate: start, chartVersion: 0, lastManualJournalNumber: 0 });

  // ---- History before the Books Start Date ----
  const invoice = (id: string, unitId: string, rent: number, deposit: number, paid: number, invoiceDate: Date) =>
    db.seed("invoice", {
      id,
      companyId: C,
      invoiceNumber: `INV-${id}`,
      tenantId: "t1",
      unitId,
      buildingId: "b1",
      leaseId: `lease-${unitId}`,
      totalAmount: rent + deposit,
      rentAmount: rent,
      securityDepositAmount: deposit || null,
      includesSecurityDeposit: deposit > 0,
      paidAmount: paid,
      balance: rent + deposit - paid,
      status: paid ? "PARTIALLY_PAID" : "PENDING",
      dueDate: invoiceDate,
      invoiceDate,
      isDeleted: false,
    });
  invoice("i1", "u1", 500, 0, 200, day("2026-09-01")); // Owner's Unit, part paid
  invoice("i2", "u2", 400, 300, 0, day("2026-09-05")); // Company Unit, rent + deposit unpaid
  db.seed("financialPayment", {
    id: "p0",
    companyId: C,
    invoiceId: "i1",
    unitId: "u1",
    tenantId: "t1",
    amount: 200,
    allocatedRent: 200,
    allocatedDeposit: 0,
    accountId: "cash",
    paidAt: day("2026-09-10"),
    receiptNumber: "RCT-p0",
  });
  db.seed("lease", { id: "lease-u2", companyId: C });
  db.seed("ownerInvoice", { id: "oi1", companyId: C, ownerId: "o1", invoiceNumber: "OI-1", totalAmount: 50, balance: 50, status: "PENDING", invoiceDate: day("2026-09-15") });
  db.seed("ownerLedgerTransaction", { companyId: C, ownerId: "o1", type: "RENT_INCOME", amount: 800, createdAt: day("2026-09-02") });
  db.seed("ownerLedgerTransaction", { companyId: C, ownerId: "o1", type: "OWNER_PAYOUT", amount: 100, createdAt: day("2026-09-03") });
  db.seed("salaryAdvance", { id: "adv1", companyId: C, employeeId: "e1", amount: 60, remainingBalance: 60, status: "APPROVED", requestDate: day("2026-09-20"), isDeleted: false });
  db.seed("posSale", { companyId: C, tenantId: "t1", amountOwed: 30, isDeleted: false, status: "COMPLETED", soldAt: day("2026-09-12") });
  db.seed("posTenantPayment", { companyId: C, tenantId: "t1", amount: 10, isDeleted: false, paidAt: day("2026-09-14") });
  db.seed("bulkUtilityBill", { id: "bill1", companyId: C, utilityType: "ELECTRICITY", periodKey: "2026-08-01..2026-08-31", totalAmount: 120, paidAmount: 20, balance: 100, status: "PART_PAID", billDate: day("2026-09-20"), reference: "EL-9" });
  db.seed("bulkUtilityBillPayment", { companyId: C, bulkUtilityBillId: "bill1", amount: 20, paidAt: day("2026-09-25"), isCancelled: false });
  // Stock: 10 bulbs @ $2 with 3 used before the start; 5 pipes with no cost yet.
  db.seed("inventoryItem", { id: "s1", companyId: C, name: "Bulbs", isDeleted: false, quantityOnHand: 7, stockOpenedAt: day("2026-09-01") });
  db.seed("inventoryItem", { id: "s2", companyId: C, name: "Pipes", isDeleted: false, quantityOnHand: 5, stockOpenedAt: day("2026-09-01") });
  db.seed("stockBatch", { id: "sb1", companyId: C, itemKind: "SUPPLY", itemId: "s1", source: "OPENING", receivedAt: day("2026-09-01"), quantityReceived: 10, quantityLeft: 7, costPerUnit: 2, costMissing: false, expiresAt: null });
  db.seed("stockBatchDraw", { companyId: C, batchId: "sb1", quantity: 3, drawnAt: day("2026-09-10"), costPerUnit: 2, costMissing: false });
  db.seed("stockBatch", { id: "sb2", companyId: C, itemKind: "SUPPLY", itemId: "s2", source: "OPENING", receivedAt: day("2026-09-01"), quantityReceived: 5, quantityLeft: 5, costPerUnit: 0, costMissing: true, expiresAt: null });

  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

const amounts = async (ctx: Ctx) =>
  Object.fromEntries((await gatherOpeningLines(ctx.db.direct, C, start)).lines.map((l) => [l.key, l.amount]));

async function expectHealthy(ctx: Ctx) {
  const health = await getBooksHealthCheck(ctx.db.direct, C, day("2026-12-31"));
  expect(health.rows.filter((r) => !r.ok).map((r) => [r.key, r.expected, r.actual])).toEqual([]);
}

async function expectBalanced(ctx: Ctx, asOf = day("2026-12-30", 12)) {
  const sheet = await getBalanceSheetReport(ctx.db.direct, C, asOf);
  expect({ balanced: sheet.balanced, difference: sheet.difference }).toEqual({ balanced: true, difference: 0 });
  const tb = await getTrialBalanceReport(ctx.db.direct, C, asOf);
  expect(tb.totals.debit).toBe(tb.totals.credit);
  return sheet;
}

describe("Opening Balances", () => {
  it("pre-fills every line from the records as at the Books Start Date", async () => {
    const ctx = await setup();
    expect(await amounts(ctx)).toEqual({
      "cash:cash": 1000,
      RENT_RECEIVABLE: 1000, // 300 left on i1 + 700 on i2
      OWNER_RECEIVABLE: 50,
      SHOP_RECEIVABLE: 20,
      SALARY_ADVANCES: 60,
      STOCK_SUPPLIES: 14, // 7 bulbs × $2; pipes have no cost
      STOCK_SHOP: 0,
      SECURITY_DEPOSITS_HELD: 300, // as invoiced, though unpaid
      OWNER_FUNDS_PAYABLE: 700,
      UNCOLLECTED_OWNER_RENT: 300, // Owner rent part of i1 still unpaid
      OWED_TO_UTILITY_PROVIDERS: 100,
      UNCOLLECTED_SUPPLIER_UTILITY: 0,
    });
    const view = await getOpeningBalances(ctx.db.direct, C);
    expect(view.status).toBe("DRAFT");
    if (view.status !== "DRAFT") return;
    expect(view.totals).toEqual({ debit: 2144, credit: 1400 });
    expect(view.equity).toEqual({ side: "CREDIT", amount: 744 });
    expect(view.warnings.join(" ")).toMatch(/Pipes/);
    expect(view.lines.find((l) => l.key === "RENT_RECEIVABLE")!.sources.map((s) => [s.label, s.amount])).toEqual([
      ["INV-i2", 700],
      ["INV-i1", 300],
    ]);
  });

  it("confirms once into one balanced entry dated the Books Start Date, with edits", async () => {
    const ctx = await setup();
    const { entry } = await ctx.run((tx) =>
      confirmOpeningBalances(tx, C, { amounts: { SHOP_RECEIVABLE: 25 } }, { createdById: "admin" }),
    );
    expect(entry.date).toEqual(opensAt);
    const lines = ctx.db.all("journalLine").filter((l) => l.journalEntryId === entry.id);
    expect(() => normalizeJournalLines(lines as never)).not.toThrow();
    const ob = ctx.db.all("ledgerAccount").find((a) => a.systemKey === "OPENING_BALANCES")!;
    expect(lines.find((l) => l.ledgerAccountId === ob.id)).toMatchObject({ credit: 749 });

    await expect(ctx.run((tx) => confirmOpeningBalances(tx, C, {}))).rejects.toThrow(/already confirmed/);
    expect(ctx.db.all("journalEntry").filter((e) => e.sourceType === "OPENING_BALANCES")).toHaveLength(1);

    const view = await getOpeningBalances(ctx.db.direct, C);
    expect(view.status).toBe("CONFIRMED");
  });

  it("refuses before the books start and with nothing to post", async () => {
    const ctx = await setup();
    ctx.db.all("booksSettings")[0].booksStartDate = null;
    await expect(ctx.run((tx) => confirmOpeningBalances(tx, C, {}))).rejects.toThrow(/Books Start Date/);
    ctx.db.all("booksSettings")[0].booksStartDate = start;
    const zero = Object.fromEntries(Object.keys(await amounts(ctx)).map((k) => [k, 0]));
    await expect(ctx.run((tx) => confirmOpeningBalances(tx, C, { amounts: zero }))).rejects.toThrow(/zero/);
  });

  it("the books stay balanced and agree with every record through a mixed sequence, a catch-up and a re-open", async () => {
    const ctx = await setup();
    await ctx.run((tx) => confirmOpeningBalances(tx, C, {}));
    await expectHealthy(ctx);
    await expectBalanced(ctx);

    // A Tenant pays $150 of rent on the old Invoice (Owner's Unit, 10% Service Fee).
    await ctx.run(async (tx) => {
      const payment = await tx.financialPayment.create({
        data: { id: "p1", companyId: C, invoiceId: "i1", unitId: "u1", tenantId: "t1", amount: 150, accountId: "cash", paidAt: day("2026-10-03"), receiptNumber: "RCT-p1", allocatedRent: 150, allocatedDeposit: 0 } as never,
      });
      await postCashAndBank(tx, { companyId: C, entries: planPaymentEntries(payment), referenceType: "PAYMENT", referenceId: payment.id, requireActive: true });
      await recordPaymentInBooks(tx, { companyId: C, payment, allocation: { ...emptyCharges(), RENT: 150 } });
    });
    // An Owner Payout, a new Invoice, and the pipes' cost found ($3 each).
    await ctx.run((tx) =>
      recordOwnerPayout(tx, { companyId: C, ownerId: "o1", ownerName: "Faadumo", note: "Oct", accountId: "cash", amount: 100, now: day("2026-10-04") }),
    );
    ctx.db.seed("invoice", { id: "i3", companyId: C, invoiceNumber: "INV-i3", tenantId: "t1", unitId: "u2", buildingId: "b1", totalAmount: 250, rentAmount: 250, includesSecurityDeposit: false, paidAmount: 0, balance: 250, status: "PENDING", dueDate: day("2026-10-06"), invoiceDate: day("2026-10-06"), isDeleted: false });
    await ctx.run((tx) => syncInvoiceBooks(tx, { companyId: C, invoiceId: "i3" }));
    await ctx.run((tx) => setMissingBatchCost(tx, { companyId: C, kind: "SUPPLY", itemId: "s2", batchId: "sb2", costPerUnit: 3 }));
    const catchUps = ctx.db.all("journalEntry").filter((e) => e.sourceType === "OPENING_CATCH_UP");
    expect(catchUps.map((e) => [e.totalAmount, (e.date as Date).toISOString()])).toEqual([[15, opensAt.toISOString()]]);

    await expectHealthy(ctx);
    const sheet = await expectBalanced(ctx);
    expect(sheet.equity.profitThisYear).toBe(265); // Service Fee 15 + Rent 250
    const pnl = await getProfitAndLossReport(ctx.db.direct, C, { from: start, to: day("2026-10-31", 23) });
    expect(pnl.netProfit.amount).toBe(265);
    expect(pnl.revenue.rows.map((r) => [r.name, r.amount])).toEqual([
      ["Rent Income", 250],
      ["Service Fee Income", 15],
    ]);
    // Before the opening date the books hold nothing (Brief 15 A: the books open at the Company's midnight, opensAt).
    expect((await getBalanceSheetReport(ctx.db.direct, C, new Date(opensAt.getTime() - 1))).totals.assets).toBe(0);

    // Re-open (reason required): the opening entry and the catch-up are reversed on the start date.
    await expect(ctx.run((tx) => reopenOpeningBalances(tx, C, { reason: " " }))).rejects.toThrow(/reason/);
    const out = await ctx.run((tx) => reopenOpeningBalances(tx, C, { reason: "Stock was missed" }));
    expect(out.catchUpsReversed).toBe(1);
    expect(out.reversal.date).toEqual(opensAt); // the reversal keeps the opening entry's own date
    const draft = await getOpeningBalances(ctx.db.direct, C);
    expect(draft.status).toBe("DRAFT");
    if (draft.status === "DRAFT") {
      expect(draft.history).toHaveLength(1);
      expect(draft.lines.find((l) => l.key === "STOCK_SUPPLIES")!.amount).toBe(29); // 14 + 5 pipes × $3
      // Running balances are worked out from today less what posted since: unchanged.
      expect(draft.lines.find((l) => l.key === "cash:cash")!.amount).toBe(1000);
      expect(draft.lines.find((l) => l.key === "OWNER_FUNDS_PAYABLE")!.amount).toBe(700);
    }
    await ctx.run((tx) => confirmOpeningBalances(tx, C, {}));
    await expectHealthy(ctx);
    await expectBalanced(ctx);
  });

  it("a Cash & Bank Opening Balance dated before the start, set after confirming, catches up on the start date", async () => {
    const ctx = await setup();
    await ctx.run((tx) => confirmOpeningBalances(tx, C, {}));
    ctx.db.seed("account", { id: "bank", companyId: C, name: "Salaam Bank", balance: 500, isDeleted: false, isActive: true });
    await ctx.run((tx) =>
      postCashAndBankOpening(tx, { companyId: C, accountId: "bank", accountName: "Salaam Bank", amount: 500, openingDate: day("2026-09-01") }),
    );
    const entry = ctx.db.all("journalEntry").find((e) => e.sourceType === "OPENING_CATCH_UP")!;
    expect(entry).toMatchObject({ totalAmount: 500, sourceId: "cash:bank" });
    expect(entry.date).toEqual(opensAt);
    await expectHealthy(ctx);
    await expectBalanced(ctx);
  });
});
