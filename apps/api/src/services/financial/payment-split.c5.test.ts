import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { postCashAndBank, withCashAndBankTransaction } from "./cash-and-bank-posting.service";
import { planPaymentEntries } from "./cash-and-bank-rules";
import { emptyCharges, type ChargeAmounts } from "./charges";
import { ensureChartOfAccounts, getLedgerTotals } from "@/services/books/books.service";
import { recordPaymentInBooks, syncInvoiceBooks } from "@/services/financial/rent-postings.service";
import { isOwnerLedgerCredit } from "@/services/owner-ledger-rules";
import { fixPaymentSplit, listSplitProblems, SPLIT_PROBLEM_REASONS } from "./payment-split.service";

/**
 * Tier 2 C5 (ledger review, M1 note 3; round 4 Q4-7). M1 stopped one gateway payment on an
 * Invoice from exempting every later payment from the rent-overpay check, but only for NEW
 * payments. Split corrections and the split-problem report still exempted the whole Invoice
 * once it had one gateway payment, so a correction could make a payment take rent that was
 * already taken (the Owner credited twice), and the report hid it.
 */

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const r2 = (n: number) => Math.round(n * 100) / 100;
const ch = (c: Partial<ChargeAmounts>): ChargeAmounts => ({ ...emptyCharges(), ...c });

// Invoice: rent 600 + Security Deposit 600 = 1200.
async function setup() {
  const db = new FakePrisma();
  db.defaults.financialPayment = { isDeleted: false, status: "PAID" };
  db.defaults.ownerLedgerTransaction = { isDeleted: false };
  db.seed("company", { id: C, currency: "USD" });
  db.seed("account", { id: "bank", companyId: C, name: "EVC Plus", balance: 0, isDeleted: false, isActive: true });
  db.seed("ownership", { companyId: C, unitId: "u1", ownerId: "o1", isDeleted: false, isActive: true, startDate: day("2025-01-01") });
  db.seed("booksSettings", { companyId: C, booksStartDate: day("2026-09-01"), chartVersion: 0, lastManualJournalNumber: 0, utilitySupplierVersion: 1 });
  await ensureChartOfAccounts(db.direct, C);
  db.seed("invoice", {
    id: "i1", companyId: C, invoiceNumber: "INV-26-000001", tenantId: "t1", unitId: "u1", buildingId: "b1",
    totalAmount: 1200, rentAmount: 600, securityDepositAmount: 600, includesSecurityDeposit: true,
    waterAmount: null, electricityAmount: null, wasteAmount: null, paidAmount: 0, balance: 1200,
    status: "PENDING", dueDate: day("2026-09-05"), invoiceDate: day("2026-09-02"), isDeleted: false,
  });
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => withCashAndBankTransaction(work, { client: db.runner });
  await run((tx) => syncInvoiceBooks(tx, { companyId: C, invoiceId: "i1" }));
  return { db, run };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

/** A payment recorded as the live path records it; `gatewayReference` makes it a WaafiPay payment. */
const pay = (ctx: Ctx, id: string, amount: number, allocation: ChargeAmounts, paidAt: string, gatewayReference: string | null = null) =>
  ctx.run(async (tx) => {
    const payment = await tx.financialPayment.create({
      data: {
        id, companyId: C, invoiceId: "i1", unitId: "u1", tenantId: "t1", amount, accountId: "bank",
        paidAt: day(paidAt), receiptNumber: `RCP-${id}`, gatewayReference,
        allocatedRent: allocation.RENT, allocatedDeposit: allocation.SECURITY_DEPOSIT,
        allocatedWater: 0, allocatedElectricity: 0, allocatedWaste: 0,
      } as never,
    });
    await postCashAndBank(tx, { companyId: C, entries: planPaymentEntries(payment), referenceType: "PAYMENT", referenceId: payment.id, requireActive: true });
    return recordPaymentInBooks(tx, { companyId: C, payment, allocation });
  });

const ownerLedger = (ctx: Ctx) =>
  r2(
    ctx.db
      .all("ownerLedgerTransaction")
      .filter((t) => !t.isDeleted)
      .reduce((s, t) => s + (isOwnerLedgerCredit(t.type as string) ? 1 : -1) * (t.amount as number), 0),
  );

async function credit(ctx: Ctx, key: string) {
  const a = ctx.db.all("ledgerAccount").find((x) => x.systemKey === key)!;
  const t = (await getLedgerTotals(ctx.db.asGlobalClient, C)).get(a.id as string);
  return t ? r2(t.credit - t.debit) : 0;
}

const fix = (ctx: Ctx, paymentId: string, split: Partial<ChargeAmounts>) =>
  ctx.run((tx) => fixPaymentSplit(tx, { companyId: C, paymentId, split: { ...emptyCharges(), ...split } }));

describe("C5: split corrections and the split report take rent once, gateway payment or not", () => {
  it("re-splitting a manual payment onto rent the gateway payment already paid is refused", async () => {
    const ctx = await setup();
    await pay(ctx, "g1", 600, ch({ RENT: 600 }), "2026-09-02", "INV-g1-ref");
    await pay(ctx, "m1", 600, ch({ SECURITY_DEPOSIT: 600 }), "2026-09-03");
    expect(ownerLedger(ctx)).toBe(600);

    await expect(fix(ctx, "m1", { RENT: 600 })).rejects.toThrow(/Rent would still be paid 1200\.00 of 600\.00 billed on INV-26-000001/);

    // Nothing moved: the Owner has the rent once, the deposit is still held.
    expect(ownerLedger(ctx)).toBe(600);
    expect(await credit(ctx, "OWNER_FUNDS_PAYABLE")).toBe(600);
    expect(await credit(ctx, "SECURITY_DEPOSITS_HELD")).toBe(600);
    const m1 = ctx.db.all("financialPayment").find((p) => p.id === "m1")!;
    expect([m1.allocatedRent, m1.allocatedDeposit]).toEqual([0, 600]);
  });

  it("re-splitting the gateway payment itself onto rent already paid is refused", async () => {
    const ctx = await setup();
    await pay(ctx, "g1", 600, ch({ SECURITY_DEPOSIT: 600 }), "2026-09-02", "INV-g1-ref");
    await pay(ctx, "m1", 600, ch({ RENT: 600 }), "2026-09-03");

    await expect(fix(ctx, "g1", { RENT: 600 })).rejects.toThrow(/Rent would still be paid 1200\.00 of 600\.00/);
    expect(ownerLedger(ctx)).toBe(600);
  });

  it("the only payment, a gateway payment, cannot be re-split to take the Invoice's rent twice", async () => {
    const ctx = await setup();
    await pay(ctx, "g1", 1200, ch({ RENT: 600, SECURITY_DEPOSIT: 600 }), "2026-09-02", "INV-g1-ref");

    await expect(fix(ctx, "g1", { RENT: 1200 })).rejects.toThrow(/Rent would still be paid 1200\.00 of 600\.00/);
    expect(ownerLedger(ctx)).toBe(600);
    expect(await credit(ctx, "SECURITY_DEPOSITS_HELD")).toBe(600);
  });

  it("the split report lists rent taken twice on an Invoice that has a gateway payment", async () => {
    const ctx = await setup();
    await pay(ctx, "g1", 600, ch({ RENT: 600 }), "2026-09-02", "INV-g1-ref");
    // Saved by a split correction before C5: the manual payment also on rent.
    ctx.db.seed("financialPayment", {
      id: "m1", companyId: C, invoiceId: "i1", unitId: "u1", tenantId: "t1", amount: 600, accountId: "bank",
      paidAt: day("2026-09-03"), receiptNumber: "RCP-m1", gatewayReference: null, allocatedRent: 600, allocatedDeposit: 0,
      allocatedWater: 0, allocatedElectricity: 0, allocatedWaste: 0, createdAt: day("2026-09-03"),
    });

    const problems = await listSplitProblems(ctx.db.asGlobalClient, C);
    expect(problems).toHaveLength(1);
    expect(problems[0].invoiceNumber).toBe("INV-26-000001");
    expect(problems[0].over).toEqual([{ type: "RENT", label: "Rent", billed: 600, paid: 1200 }]);
    expect(problems[0].payments.map((p) => [p.id, p.gateway])).toEqual([["g1", true], ["m1", false]]);

    // Putting the manual payment on the deposit still owed is accepted and clears the report.
    await fix(ctx, "m1", { SECURITY_DEPOSIT: 600 });
    expect(await listSplitProblems(ctx.db.asGlobalClient, C)).toEqual([]);
  });

  it("control: a correction that leaves every charge within what it billed is accepted with a gateway payment present", async () => {
    const ctx = await setup();
    await pay(ctx, "g1", 300, ch({ RENT: 300 }), "2026-09-02", "INV-g1-ref");
    await pay(ctx, "m1", 300, ch({ SECURITY_DEPOSIT: 300 }), "2026-09-03");
    expect(ownerLedger(ctx)).toBe(300);

    // Swap the two: each step leaves rent and deposit within what they billed.
    await fix(ctx, "g1", { SECURITY_DEPOSIT: 300 });
    await fix(ctx, "m1", { RENT: 300 });
    expect(await listSplitProblems(ctx.db.asGlobalClient, C)).toEqual([]);
    expect(ownerLedger(ctx)).toBe(300);
    expect(await credit(ctx, "OWNER_FUNDS_PAYABLE")).toBe(300);
    expect(await credit(ctx, "SECURITY_DEPOSITS_HELD")).toBe(600);
  });

  it("a re-split that passes through rent paid twice is refused even when it ends within billed (one Payment at a time)", async () => {
    const ctx = await setup();
    await pay(ctx, "g1", 600, ch({ RENT: 300, SECURITY_DEPOSIT: 300 }), "2026-09-02", "INV-g1-ref");
    await pay(ctx, "m1", 600, ch({ RENT: 300, SECURITY_DEPOSIT: 300 }), "2026-09-03");
    await expect(fix(ctx, "g1", { RENT: 600 })).rejects.toThrow(/Rent would still be paid 900\.00 of 600\.00/);
    expect(ownerLedger(ctx)).toBe(600);
  });

  it("a gateway overpayment's excess on rent is listed, and no re-split on that Invoice can hide it (decision R5-A2-1)", async () => {
    const ctx = await setup();
    // M1: a WaafiPay payment above the balance is recorded (the money is taken), excess on rent.
    await pay(ctx, "g1", 1300, ch({ RENT: 700, SECURITY_DEPOSIT: 600 }), "2026-09-02", "INV-g1-ref");

    const problems = await listSplitProblems(ctx.db.asGlobalClient, C);
    expect(problems.map((p) => p.over)).toEqual([[{ type: "RENT", label: "Rent", billed: 600, paid: 700 }]]);
    await expect(fix(ctx, "g1", { RENT: 600, SECURITY_DEPOSIT: 700 })).rejects.toThrow(/Security deposit would still be paid 700\.00 of 600\.00/);
    await expect(fix(ctx, "g1", { RENT: 700, SECURITY_DEPOSIT: 600 })).rejects.toThrow(/Rent would still be paid 700\.00 of 600\.00/);
  });
});

/** A Payment row as a pre-C5 correction or an old code path left it (not through the live checks). */
const seedPayment = (ctx: Ctx, id: string, amount: number, allocation: Partial<ChargeAmounts>, paidAt: string, gatewayReference: string | null = null) =>
  ctx.db.seed("financialPayment", {
    id, companyId: C, invoiceId: "i1", unitId: "u1", tenantId: "t1", amount, accountId: "bank",
    paidAt: day(paidAt), receiptNumber: `RCP-${id}`, gatewayReference,
    allocatedRent: allocation.RENT ?? 0, allocatedDeposit: allocation.SECURITY_DEPOSIT ?? 0,
    allocatedWater: 0, allocatedElectricity: 0, allocatedWaste: 0, createdAt: day(paidAt),
  });

describe("the split report in two groups (round 5 R5-A2-1, the addition; brief 8 A)", () => {
  it("RENT_OVER_WITHIN_TOTAL: rent taken twice inside the total is the act-now group, and the list reaches empty once fixed", async () => {
    const ctx = await setup();
    await pay(ctx, "g1", 600, ch({ RENT: 600 }), "2026-09-02", "INV-g1-ref");
    seedPayment(ctx, "m1", 600, { RENT: 600 }, "2026-09-03");
    const [p] = await listSplitProblems(ctx.db.asGlobalClient, C);
    expect({ group: p.group, excess: p.excess, overWithinTotal: p.overWithinTotal, groupReason: p.groupReason }).toEqual({
      group: "RENT_OVER_WITHIN_TOTAL", excess: 0, overWithinTotal: 600, groupReason: SPLIT_PROBLEM_REASONS.RENT_OVER_WITHIN_TOTAL,
    });
    await fix(ctx, "m1", { SECURITY_DEPOSIT: 600 });
    expect((await listSplitProblems(ctx.db.asGlobalClient, C)).filter((x) => x.group === "RENT_OVER_WITHIN_TOTAL")).toEqual([]);
  });

  it("a deposit chosen twice inside the total is in the act-now group too (the same defect, the same fix)", async () => {
    const ctx = await setup();
    seedPayment(ctx, "m1", 600, { SECURITY_DEPOSIT: 600 }, "2026-09-02");
    seedPayment(ctx, "m2", 600, { SECURITY_DEPOSIT: 600 }, "2026-09-03");
    const [p] = await listSplitProblems(ctx.db.asGlobalClient, C);
    expect([p.group, p.over.map((o) => o.type), p.excess, p.overWithinTotal]).toEqual(["RENT_OVER_WITHIN_TOTAL", ["SECURITY_DEPOSIT"], 0, 600]);
  });

  it("OVER_TOTAL: a gateway overpayment is the acknowledged group, with its excess and the row 11 reason; no re-split clears it", async () => {
    const ctx = await setup();
    await pay(ctx, "g1", 1300, ch({ RENT: 700, SECURITY_DEPOSIT: 600 }), "2026-09-02", "INV-g1-ref");
    const [p] = await listSplitProblems(ctx.db.asGlobalClient, C);
    expect({ group: p.group, excess: p.excess, overWithinTotal: p.overWithinTotal }).toEqual({ group: "OVER_TOTAL", excess: 100, overWithinTotal: 0 });
    expect(p.groupReason).toBe(SPLIT_PROBLEM_REASONS.OVER_TOTAL);
    expect(p.groupReason).toMatch(/row 11/);
    await expect(fix(ctx, "g1", { RENT: 600, SECURITY_DEPOSIT: 700 })).rejects.toThrow(/would still be paid/);
  });

  it("an OVER_TOTAL Invoice that also took rent twice inside its total stays OVER_TOTAL, and says how much is mis-split", async () => {
    const ctx = await setup();
    // 1300 on 1200 billed, all on rent: 100 over the total, and 600 on rent where the deposit was owed.
    seedPayment(ctx, "g1", 1300, { RENT: 1300 }, "2026-09-02", "INV-g1-ref");
    const [p] = await listSplitProblems(ctx.db.asGlobalClient, C);
    expect([p.group, p.excess, p.overWithinTotal]).toEqual(["OVER_TOTAL", 100, 600]);
    // It is not in the act-now group, because no re-split is accepted while the total is over.
    await expect(fix(ctx, "g1", { RENT: 700, SECURITY_DEPOSIT: 600 })).rejects.toThrow(/Rent would still be paid 700\.00 of 600\.00/);
  });

  it("the older fields, the list and its order are unchanged: only group, excess, overWithinTotal and groupReason are added", async () => {
    const ctx = await setup();
    await pay(ctx, "g1", 600, ch({ RENT: 600 }), "2026-09-02", "INV-g1-ref");
    seedPayment(ctx, "m1", 600, { RENT: 600 }, "2026-09-03");
    const [p] = await listSplitProblems(ctx.db.asGlobalClient, C);
    expect(Object.keys(p).sort()).toEqual(
      ["billed", "excess", "group", "groupReason", "invoiceId", "invoiceNumber", "over", "overWithinTotal", "payments", "suggestion", "tenant"],
    );
  });
});
