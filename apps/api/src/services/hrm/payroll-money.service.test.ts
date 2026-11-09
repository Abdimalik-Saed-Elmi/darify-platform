import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { ensureChartOfAccounts } from "@/services/books/books.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { cancelSalaryAdvance, disburseSalaryAdvance, paySalaryLine, recoverSalaryAdvances } from "./payroll-money.service";

/**
 * P2-1 criterion 7 for the three hr writes that used to be made by the books
 * (event-postings.service.ts:193, 247, 333 on 9043585): the module record ends
 * in the same state as before, and it is written in the same transaction as
 * its posting, so a failed posting leaves the record exactly as it was.
 */

const C = "c1";
const start = new Date("2026-10-01T00:00:00Z");
const day = (d: string) => new Date(`${d}T00:00:00Z`);

async function setup() {
  const db = new FakePrisma();
  db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 1000, isDeleted: false, isActive: true });
  db.seed("booksSettings", { companyId: C, booksStartDate: start, chartVersion: 0, lastManualJournalNumber: 0 });
  await ensureChartOfAccounts(db.direct, C);
  const run = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withCashAndBankTransaction(work, { client: db.runner });
  return { db, run };
}

const entriesOf = (db: FakePrisma, sourceType: string, sourceId: string) =>
  db.all("journalEntry").filter((e) => e.sourceType === sourceType && e.sourceId === sourceId && !e.reversedAt);

describe("salary line paid (was event-postings.service.ts:193)", () => {
  it("ends PAID with the paid date and account, in the same transaction as its Journal Entry", async () => {
    const { db, run } = await setup();
    db.seed("payrollLine", { id: "pl1", status: "PROCESSED", netSalary: 400, paidAt: null, accountId: null });
    await run((tx) =>
      paySalaryLine(tx, { companyId: C, lineId: "pl1", accountId: "cash", netAmount: 400, staffName: "Hodan", paidAt: day("2026-10-30") }),
    );
    expect(db.all("payrollLine")[0]).toMatchObject({ status: "PAID", paidAt: day("2026-10-30"), accountId: "cash" });
    expect(entriesOf(db, JOURNAL_SOURCE.PAYROLL_LINE, "pl1")).toHaveLength(1);
    expect(db.all("account").find((a) => a.id === "cash")!.balance).toBe(600);
  });

  it("a failed posting leaves the line PROCESSED and the cash untouched", async () => {
    const { db, run } = await setup();
    db.seed("payrollLine", { id: "pl1", status: "PROCESSED", netSalary: 400, paidAt: null, accountId: null });
    db.failOn.add("journalEntry");
    await expect(
      run((tx) => paySalaryLine(tx, { companyId: C, lineId: "pl1", accountId: "cash", netAmount: 400, staffName: "Hodan" })),
    ).rejects.toThrow(/journalEntry/);
    expect(db.all("payrollLine")[0]).toMatchObject({ status: "PROCESSED", paidAt: null, accountId: null });
    expect(db.all("account").find((a) => a.id === "cash")!.balance).toBe(1000);
    expect(db.all("accountTransaction")).toHaveLength(0);
  });
});

describe("salary advances recovered in payroll (was event-postings.service.ts:247)", () => {
  const advance = (id: string, remainingBalance: number, over: Record<string, unknown> = {}) => ({
    id,
    companyId: C,
    employeeId: "emp1",
    accountId: "cash",
    amount: remainingBalance,
    remainingBalance,
    repaymentType: "LUMP_SUM",
    status: "APPROVED",
    isDeleted: false,
    ...over,
  });

  it("every outstanding lump-sum advance ends REPAID with 0 remaining; others are untouched; one entry for the sum", async () => {
    const { db, run } = await setup();
    db.seed("salaryAdvance", advance("a1", 60));
    db.seed("salaryAdvance", advance("a2", 40, { status: "PAID" }));
    db.seed("salaryAdvance", advance("a3", 25, { repaymentType: "INSTALLMENT" })); // not lump sum
    db.seed("salaryAdvance", advance("a4", 10, { employeeId: "emp2" })); // someone else's
    db.seed("salaryAdvance", advance("a5", 0, { status: "REPAID" })); // already recovered
    const recovered = await run((tx) =>
      recoverSalaryAdvances(tx, { companyId: C, employeeId: "emp1", payrollLineId: "pl1", date: day("2026-10-28") }),
    );
    expect(recovered).toBe(100);
    const by = Object.fromEntries(db.all("salaryAdvance").map((a) => [a.id, { status: a.status, remainingBalance: a.remainingBalance }]));
    expect(by).toEqual({
      a1: { status: "REPAID", remainingBalance: 0 },
      a2: { status: "REPAID", remainingBalance: 0 },
      a3: { status: "APPROVED", remainingBalance: 25 },
      a4: { status: "APPROVED", remainingBalance: 10 },
      a5: { status: "REPAID", remainingBalance: 0 },
    });
    expect(entriesOf(db, JOURNAL_SOURCE.ADVANCE_RECOVERY, "pl1")).toHaveLength(1);
  });

  it("a failed posting leaves every advance as it was", async () => {
    const { db, run } = await setup();
    db.seed("salaryAdvance", advance("a1", 60));
    db.failOn.add("journalEntry");
    await expect(run((tx) => recoverSalaryAdvances(tx, { companyId: C, employeeId: "emp1", payrollLineId: "pl1" }))).rejects.toThrow(
      /journalEntry/,
    );
    expect(db.all("salaryAdvance")[0]).toMatchObject({ status: "APPROVED", remainingBalance: 60 });
    expect(db.all("journalEntry")).toHaveLength(0);
  });
});

describe("salary advance cancelled (was event-postings.service.ts:333)", () => {
  it("ends CANCELLED and deleted, the unrecovered paid part back in cash, in one transaction with its entry", async () => {
    const { db, run } = await setup();
    db.seed("salaryAdvance", { id: "a1", companyId: C, employeeId: "e", accountId: "cash", amount: 80, remainingBalance: 80, isDeleted: false, status: "APPROVED" });
    await run((tx) => disburseSalaryAdvance(tx, { companyId: C, advance: { id: "a1", accountId: "cash", amount: 80 }, staffName: "A" }));
    expect(db.all("account").find((a) => a.id === "cash")!.balance).toBe(920);
    await run((tx) => cancelSalaryAdvance(tx, { companyId: C, advance: { id: "a1", accountId: "cash", remainingBalance: 80 } }));
    expect(db.all("salaryAdvance")[0]).toMatchObject({ status: "CANCELLED", isDeleted: true, remainingBalance: 80 });
    expect(db.all("account").find((a) => a.id === "cash")!.balance).toBe(1000);
    expect(entriesOf(db, JOURNAL_SOURCE.SALARY_ADVANCE_CANCEL, "a1")).toHaveLength(1);
  });

  it("a failed posting leaves the advance APPROVED and the cash where it was", async () => {
    const { db, run } = await setup();
    db.seed("salaryAdvance", { id: "a1", companyId: C, employeeId: "e", accountId: "cash", amount: 80, remainingBalance: 80, isDeleted: false, status: "APPROVED" });
    await run((tx) => disburseSalaryAdvance(tx, { companyId: C, advance: { id: "a1", accountId: "cash", amount: 80 }, staffName: "A" }));
    db.failOn.add("journalEntry");
    await expect(
      run((tx) => cancelSalaryAdvance(tx, { companyId: C, advance: { id: "a1", accountId: "cash", remainingBalance: 80 } })),
    ).rejects.toThrow(/journalEntry/);
    expect(db.all("salaryAdvance")[0]).toMatchObject({ status: "APPROVED", isDeleted: false });
    expect(db.all("account").find((a) => a.id === "cash")!.balance).toBe(920);
  });
});
