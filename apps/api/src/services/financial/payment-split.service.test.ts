import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { postCashAndBank, withCashAndBankTransaction } from "./cash-and-bank-posting.service";
import { planPaymentEntries } from "./cash-and-bank-rules";
import { emptyCharges, type ChargeAmounts } from "./charges";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import { recordPaymentInBooks, syncInvoiceBooks } from "@/services/financial/rent-postings.service";
import { runBooksCatchUp } from "@/services/books/books-catch-up.service";
import { isOwnerLedgerCredit } from "@/services/owner-ledger-rules";
import { fixPaymentSplit, listSplitProblems } from "./payment-split.service";
import { registerBooksModulePorts } from "@/routes/books-module-ports";

// The books read stock and shop through their module ports (P2-1); plug them in as the app does.
registerBooksModulePorts();

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const r2 = (n: number) => Math.round(n * 100) / 100;
const ch = (c: Partial<ChargeAmounts>): ChargeAmounts => ({ ...emptyCharges(), ...c });

async function setup() {
  const db = new FakePrisma();
  db.defaults.financialPayment = { isDeleted: false, status: "PAID" };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("company", { id: C, currency: "USD" });
  db.seed("account", { id: "bank", companyId: C, name: "Salaam Bank", balance: 0, isDeleted: false, isActive: true });
  db.seed("ownership", { companyId: C, unitId: "u1", ownerId: "o1", isDeleted: false, isActive: true, startDate: day("2025-01-01") });
  db.seed("booksSettings", { companyId: C, booksStartDate: day("2026-09-01"), chartVersion: 0, lastManualJournalNumber: 0, utilitySupplierVersion: 1 });
  await ensureChartOfAccounts(db.direct, C);
  db.seed("invoice", {
    id: "i1", companyId: C, invoiceNumber: "INV-26-0868", tenantId: "t1", unitId: "u1", buildingId: "b1",
    totalAmount: 1200, rentAmount: 600, securityDepositAmount: 600, includesSecurityDeposit: true,
    waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 1200,
    status: "PENDING", dueDate: day("2026-09-05"), invoiceDate: day("2026-09-02"), isDeleted: false,
  });
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  await run((tx) => syncInvoiceBooks(tx, { companyId: C, invoiceId: "i1" }));
  return { db, run };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

const pay = (ctx: Ctx, id: string, allocation: ChargeAmounts, paidAt: string) =>
  ctx.run(async (tx) => {
    const payment = await tx.financialPayment.create({
      data: {
        id, companyId: C, invoiceId: "i1", unitId: "u1", tenantId: "t1", amount: 600, accountId: "bank",
        paidAt: day(paidAt), receiptNumber: `RCP-${id}`,
        allocatedRent: allocation.RENT, allocatedDeposit: allocation.SECURITY_DEPOSIT,
        allocatedWater: 0, allocatedElectricity: 0, allocatedWaste: 0,
      } as never,
    });
    await postCashAndBank(tx, { companyId: C, entries: planPaymentEntries(payment), referenceType: "PAYMENT", referenceId: payment.id, requireActive: true });
    return recordPaymentInBooks(tx, { companyId: C, payment, allocation });
  });

async function credit(ctx: Ctx, key: string) {
  const a = ctx.db.all("ledgerAccount").find((x) => x.systemKey === key)!;
  const t = (await getLedgerTotals(ctx.db.asGlobalClient, C)).get(a.id as string);
  return t ? r2(t.credit - t.debit) : 0;
}

describe("payment splits", () => {
  it("a payment that would pay the deposit twice is refused", async () => {
    const ctx = await setup();
    await pay(ctx, "p1", ch({ SECURITY_DEPOSIT: 600 }), "2026-09-02");
    await expect(pay(ctx, "p2", ch({ SECURITY_DEPOSIT: 600 }), "2026-09-03")).rejects.toThrow(/billed only 600\.00/);
    expect(ctx.db.all("financialPayment")).toHaveLength(1);
  });

  it("an existing double split is listed with a suggestion, and fixing it redoes the Owner share and the books", async () => {
    const ctx = await setup();
    await pay(ctx, "p1", ch({ SECURITY_DEPOSIT: 600 }), "2026-09-02");
    // Saved before the check existed: the second payment also on the deposit.
    ctx.db.seed("financialPayment", {
      id: "p2", companyId: C, invoiceId: "i1", unitId: "u1", tenantId: "t1", amount: 600, accountId: "bank",
      paidAt: day("2026-09-03"), receiptNumber: "RCP-p2", allocatedRent: 0, allocatedDeposit: 600,
      allocatedWater: 0, allocatedElectricity: 0, allocatedWaste: 0, createdAt: day("2026-09-03"),
    });
    await ctx.db.direct.invoice.update({ where: { id: "i1" }, data: { paidAmount: 1200, balance: 0, status: "PAID" } });
    await runBooksCatchUp(C, { db: ctx.db.asGlobalClient, run: ctx.run });

    const problems = await listSplitProblems(ctx.db.asGlobalClient, C);
    expect(problems).toHaveLength(1);
    expect(problems[0].over).toEqual([{ type: "SECURITY_DEPOSIT", label: "Security deposit", billed: 600, paid: 1200 }]);
    expect(problems[0].suggestion.p2).toMatchObject({ RENT: 600, SECURITY_DEPOSIT: 0 });

    await expect(
      ctx.run((tx) => fixPaymentSplit(tx, { companyId: C, paymentId: "p2", split: { RENT: 500, SECURITY_DEPOSIT: 0 } })),
    ).rejects.toThrow(/must add up/);
    await ctx.run((tx) => fixPaymentSplit(tx, { companyId: C, paymentId: "p2", split: { RENT: 600, SECURITY_DEPOSIT: 0 } }));

    expect(await listSplitProblems(ctx.db.asGlobalClient, C)).toEqual([]);
    // The Owner now has the rent; held deposits are the 600 billed; nothing still owed.
    const ownerLedger = r2(
      ctx.db.all("ownerLedgerTransaction").filter((t) => !t.isDeleted).reduce((s, t) => s + (isOwnerLedgerCredit(t.type as string) ? 1 : -1) * (t.amount as number), 0),
    );
    expect(ownerLedger).toBe(600);
    expect(await credit(ctx, "OWNER_FUNDS_PAYABLE")).toBe(600);
    expect(await credit(ctx, "UNCOLLECTED_OWNER_RENT")).toBe(0);
    expect(await credit(ctx, "SECURITY_DEPOSITS_HELD")).toBe(600);
    expect(Math.abs(await credit(ctx, "RENT_RECEIVABLE"))).toBe(0);
  });
});
