import { describe, expect, it } from "vitest";
import { reconcile, type ReconciliationSides } from "./reconciliation-rules";
import { ownerRegisterAsOf } from "./owner-balances";

// Levies 1000.00 (A 333.33, B 333.33, C 333.34); A pays 333.33, B 150.00, C 400.00 (66.66 credit).
const ok: ReconciliationSides = {
  bankMinor: 88333,
  fundMinor: 100000,
  arrearsMinor: 18333,
  ownerCreditMinor: 6666,
  booksReceivableMinor: 18333,
  booksOwnerCreditMinor: 6666,
  bookNetMinor: 0,
};

describe("three-way reconciliation rules", () => {
  it("matches when bank = fund - arrears + owner credit and the control accounts tie", () => {
    const r = reconcile(ok);
    expect(r).toMatchObject({ status: "MATCHED", ownersMinor: 11667, differenceMinor: 0, failed: [], mismatches: [] });
  });

  it.each([
    ["bankMinor", ["THREE_WAY"]],
    ["fundMinor", ["THREE_WAY"]],
    ["arrearsMinor", ["THREE_WAY", "RECEIVABLE"]],
    ["ownerCreditMinor", ["THREE_WAY", "OWNER_CREDIT"]],
    ["booksReceivableMinor", ["RECEIVABLE"]],
    ["booksOwnerCreditMinor", ["OWNER_CREDIT"]],
    ["bookNetMinor", ["BOOK_BALANCE"]],
  ] as const)("one cent on %s is a MISMATCH naming %j", (side, checks) => {
    const r = reconcile({ ...ok, [side]: ok[side] + 1 });
    expect(r.status).toBe("MISMATCH");
    expect(r.failed).toEqual(checks);
    expect(r.mismatches.join(" ")).toContain("0.01");
  });

  it("a float amount is refused, never rounded", () => {
    expect(reconcile({ ...ok, bankMinor: 88333.5 }).failed).toContain("NOT_INTEGER");
  });
});

describe("owners' register", () => {
  const d = (m: number, day = 1) => new Date(Date.UTC(2025, m, day));
  const levies = [
    { id: "L1", personId: "A", levyNumber: "LV-1", amountMinor: 1000, periodStart: d(0), dueDate: d(0, 10) },
    { id: "L2", personId: "A", levyNumber: "LV-2", amountMinor: 1000, periodStart: d(1), dueDate: d(1, 10) },
  ];
  const payments = [{ id: "P1", personId: "A", amountMinor: 1500, receiptNumber: "R1", paidAt: d(0, 20) }];
  const allocations = [
    { id: "X1", levyPaymentId: "P1", levyId: "L1", amountMinor: 1000, sequence: 1 },
    { id: "X2", levyPaymentId: "P1", levyId: "L2", amountMinor: 500, sequence: 2 },
  ];

  it("an allocation to a later levy stays owner credit until that levy counts", () => {
    const jan = ownerRegisterAsOf(levies, payments, allocations, d(0, 31));
    expect(jan.totals).toMatchObject({ leviedMinor: 1000, paidMinor: 1500, arrearsMinor: 0, creditMinor: 500, balanceMinor: -500 });
    const feb = ownerRegisterAsOf(levies, payments, allocations, d(1, 28));
    expect(feb.totals).toMatchObject({ leviedMinor: 2000, paidMinor: 1500, arrearsMinor: 500, creditMinor: 0, balanceMinor: 500 });
  });
});
