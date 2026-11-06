import { describe, expect, it, vi } from "vitest";

/**
 * PINNING TEST for known bug M2 (docs/known-bugs-phase0.md, ADR-016). It asserts today's
 * behaviour ON PURPOSE: one deposit settlement that covers several unpaid invoices gives every
 * payment it creates the SAME receipt number. Scheduled for Phase 1 (or Tier 2, ADR-034). When it
 * is fixed, delete or invert this test and update docs/known-bugs-phase0.md in the same change.
 *
 * Why: applyDepositSettlement (deposit-settlement.service.ts) calls generateReceiptNumber inside
 * its loop, and generateReceiptNumber counts payments through the GLOBAL client
 * (account-ledger.service.ts), which cannot see the payments the open transaction has written.
 */

const holder = vi.hoisted(() => ({ db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> } }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));
// The books side is not under test here; the receipt numbering is.
vi.mock("@/services/books/rent-postings.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/books/rent-postings.service")>()),
  recordPaymentInBooks: vi.fn(async () => ({ invoice: null })),
  postDepositSettlement: vi.fn(async () => undefined),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { applyDepositSettlement } from "./deposit-settlement.service";

const C = "c1";
const day = (d: string) => new Date(`${d}T00:00:00Z`);

describe("KNOWN BUG M2 (pinned until Phase 1 / Tier 2): applyDepositSettlement receipt numbers", () => {
  it("PINS M2: a settlement covering two invoices gives both payments the same receipt number", async () => {
    const db = new FakePrisma();
    holder.db = db;
    db.seed("account", { id: "cash", companyId: C, name: "Cash box", balance: 0, isDeleted: false, isActive: true });
    // One earlier payment exists, so the count is 1 and the next number is ...00002.
    db.seed("financialPayment", { companyId: C, receiptNumber: "RCP-2026-00001", isDeleted: false, leaseId: "other" });
    for (const [id, month] of [["i1", "2026-08-01"], ["i2", "2026-09-01"]] as const) {
      db.seed("invoice", {
        id, companyId: C, tenantId: "t1", unitId: "u1", leaseId: "l1", totalAmount: 300, rentAmount: 300,
        paidAmount: 0, balance: 300, status: "OVERDUE", periodStartDate: day(month), isDeleted: false,
      });
    }

    await db.runner.$transaction((tx) =>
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
    );

    const fromDeposit = db.all("financialPayment").filter((p) => p.fromSecurityDeposit === true);
    expect(fromDeposit.map((p) => p.invoiceId)).toEqual(["i1", "i2"]);
    expect(fromDeposit.map((p) => p.receiptNumber)).toEqual(["RCP-2026-00002", "RCP-2026-00002"]);
  });
});
