import { describe, expect, it } from "vitest";
import {
  decideOwnerChargeSync,
  isOwnerLedgerCredit,
  ownerLedgerDelta,
} from "./owner-ledger-rules";

describe("isOwnerLedgerCredit", () => {
  it("treats rent income and Owner Top-ups as money in", () => {
    expect(isOwnerLedgerCredit("RENT_INCOME")).toBe(true);
    expect(isOwnerLedgerCredit("OWNER_TOP_UP")).toBe(true);
  });

  it("treats Service Fees, Owner Charges and Owner Payouts as money out", () => {
    expect(isOwnerLedgerCredit("SERVICE_FEE")).toBe(false);
    expect(isOwnerLedgerCredit("OTHER_FEE")).toBe(false);
    expect(isOwnerLedgerCredit("OWNER_CHARGE")).toBe(false);
    expect(isOwnerLedgerCredit("OWNER_PAYOUT")).toBe(false);
  });

  it("still reads un-migrated legacy rows correctly", () => {
    expect(isOwnerLedgerCredit("DEPOSIT")).toBe(true);
    expect(isOwnerLedgerCredit("WITHDRAWAL")).toBe(false);
  });
});

describe("ownerLedgerDelta", () => {
  it("adds credits and subtracts debits", () => {
    expect(ownerLedgerDelta("OWNER_TOP_UP", 50)).toBe(50);
    expect(ownerLedgerDelta("OWNER_CHARGE", 20)).toBe(-20);
  });
});

describe("decideOwnerChargeSync", () => {
  const owned = { unitId: "u1", activeOwnerId: "o1" };

  it("posts a new Owner Charge for an Owner-chargeable Expense on an owned Unit", () => {
    expect(
      decideOwnerChargeSync({
        existing: null,
        expense: { isOwnerChargeable: true, amount: 40, ...owned },
      }),
    ).toEqual({ reverseExisting: false, post: { ownerId: "o1", unitId: "u1", amount: 40 } });
  });

  it("does nothing when the Expense is the Company's own cost", () => {
    expect(
      decideOwnerChargeSync({
        existing: null,
        expense: { isOwnerChargeable: false, amount: 40, ...owned },
      }),
    ).toEqual({ reverseExisting: false, post: null });
  });

  it("keeps an unchanged Owner Charge", () => {
    expect(
      decideOwnerChargeSync({
        existing: { ownerId: "o1", unitId: "u1", amount: 40 },
        expense: { isOwnerChargeable: true, amount: 40, ...owned },
      }),
    ).toEqual({ reverseExisting: false, post: null });
  });

  it("re-posts when the amount changes", () => {
    expect(
      decideOwnerChargeSync({
        existing: { ownerId: "o1", unitId: "u1", amount: 40 },
        expense: { isOwnerChargeable: true, amount: 55, ...owned },
      }),
    ).toEqual({ reverseExisting: true, post: { ownerId: "o1", unitId: "u1", amount: 55 } });
  });

  it("keeps charging the original Owner when the Unit is unchanged but ownership moved", () => {
    expect(
      decideOwnerChargeSync({
        existing: { ownerId: "o-old", unitId: "u1", amount: 40 },
        expense: { isOwnerChargeable: true, amount: 60, unitId: "u1", activeOwnerId: "o-new" },
      }),
    ).toEqual({
      reverseExisting: true,
      post: { ownerId: "o-old", unitId: "u1", amount: 60 },
    });
  });

  it("moves the charge to the new Unit's Owner when the Unit changes", () => {
    expect(
      decideOwnerChargeSync({
        existing: { ownerId: "o1", unitId: "u1", amount: 40 },
        expense: { isOwnerChargeable: true, amount: 40, unitId: "u2", activeOwnerId: "o2" },
      }),
    ).toEqual({ reverseExisting: true, post: { ownerId: "o2", unitId: "u2", amount: 40 } });
  });

  it("reverses when the toggle is switched off, the Unit is cleared, or the Expense is deleted", () => {
    const existing = { ownerId: "o1", unitId: "u1", amount: 40 };
    expect(
      decideOwnerChargeSync({
        existing,
        expense: { isOwnerChargeable: false, amount: 40, ...owned },
      }),
    ).toEqual({ reverseExisting: true, post: null });
    expect(
      decideOwnerChargeSync({
        existing,
        expense: { isOwnerChargeable: true, amount: 40, unitId: null, activeOwnerId: null },
      }),
    ).toEqual({ reverseExisting: true, post: null });
    expect(decideOwnerChargeSync({ existing, expense: null })).toEqual({
      reverseExisting: true,
      post: null,
    });
  });

  it("posts nothing for a zero amount or a Unit without an Owner", () => {
    expect(
      decideOwnerChargeSync({
        existing: null,
        expense: { isOwnerChargeable: true, amount: 0, ...owned },
      }).post,
    ).toBeNull();
    expect(
      decideOwnerChargeSync({
        existing: null,
        expense: { isOwnerChargeable: true, amount: 10, unitId: "u1", activeOwnerId: null },
      }).post,
    ).toBeNull();
  });
});
