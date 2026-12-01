import { afterAll, describe, expect, it, vi } from "vitest";

/**
 * M2 FIXED (Tier 2). This file pinned known bug M2: one deposit settlement covering several unpaid
 * invoices gave every payment it created the SAME receipt number (a count on the global client that
 * could not see the open transaction's writes). Inverted in the fixing change: the settlement now
 * takes one counter number per payment row, inside its transaction.
 *
 * Decision (BASELINE-CUTOVER-plan.md §7; Tier 2 M2): a settlement covering N invoices creates N
 * payments with N receipt numbers. One shared number for several payment rows would break the
 * {companyId, receiptNumber} uniqueness the M2 index enforces from the cutoff.
 */

const holder = vi.hoisted(() => ({ db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> } }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));
// The books side is not under test here; the receipt numbering is.
vi.mock("@/services/financial/rent-postings.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/financial/rent-postings.service")>()),
  recordPaymentInBooks: vi.fn(async () => ({ invoice: null })),
  postDepositSettlement: vi.fn(async () => undefined),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { withCashAndBankTransaction } from "./cash-and-bank-posting.service";
import { applyDepositSettlement } from "./deposit-settlement.service";

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);

/*
 * THE WALL CLOCK IS PINNED TO THE FIXTURE'S YEAR. The seeded receipt is RCP-2026-00001 (a literal),
 * while the numbering - and this file's own expectation - take the year from the wall clock. The
 * two agree only while the real year is 2026: the 2027-pinned sweep of 1 Dec 2026 showed the new
 * numbers starting at 00001 in a fresh RCP-2027 series, so this file would have gone red on
 * 1 January 2027 on unchanged code. setSystemTime follows useFakeTimers so the pin takes effect
 * even when a fake clock is already installed; only Date is faked.
 */
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-10-01T12:00:00Z"));
afterAll(() => {
  vi.useRealTimers();
});

describe("M2 FIXED (Tier 2): applyDepositSettlement receipt numbers", () => {
  it("a settlement covering two invoices gives each payment its own receipt number, above the existing ones", async () => {
    const db = new FakePrisma();
    holder.db = db;
    db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 0, isDeleted: false, isActive: true });
    // One earlier receipt exists this year, so the counter starts at 1 and the next number is ...00002.
    db.seed("financialPayment", { companyId: C, receiptNumber: "RCP-2026-00001", isDeleted: false, leaseId: "other" });
    for (const [id, month] of [["i1", "2026-08-01"], ["i2", "2026-09-01"]] as const) {
      db.seed("invoice", {
        id, companyId: C, tenantId: "t1", unitId: "u1", leaseId: "l1", totalAmount: 300, rentAmount: 300,
        paidAmount: 0, balance: 300, status: "OVERDUE", periodStartDate: day(month), isDeleted: false,
      });
    }

    // As LeaseController runs it: on the retrying runner (the counter is created on first use).
    await withCashAndBankTransaction((tx) =>
      applyDepositSettlement(tx, {
        companyId: C,
        leaseId: "l1",
        unitId: "u1",
        now: day("2026-10-01"),
        plan: {
          held: 600,
          unpaidRentToOwner: 600,
          damagesToOwner: 0,
          retainedByCompany: 0,
          refundToTenant: 0,
          rentApplications: [
            { invoiceId: "i1", amount: 300 },
            { invoiceId: "i2", amount: 300 },
          ],
        },
      }),
      { client: db.runner },
    );

    const fromDeposit = db.all("financialPayment").filter((p) => p.fromSecurityDeposit === true);
    expect(fromDeposit.map((p) => p.invoiceId)).toEqual(["i1", "i2"]);
    const year = new Date().getFullYear();
    expect(fromDeposit.map((p) => p.receiptNumber)).toEqual([`RCP-${year}-00002`, `RCP-${year}-00003`]);
  });
});
