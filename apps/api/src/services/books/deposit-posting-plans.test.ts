import { describe, expect, it } from "vitest";
import { roundMoney } from "./journal-rules";
import type { JournalLineInput } from "./posting-plans";
import {
  planHeldDepositReceiptJournal,
  planHeldDepositRefundJournal,
  planHeldDepositReleaseJournal,
} from "./deposit-posting-plans";
import { planDepositSettlementJournal, planSecurityDepositRefundJournal } from "./rent-posting-plans";

/**
 * The lift (brief 8 G) moved PM's Security Deposit refund and settlement plans
 * onto the module-neutral held-deposit plans. The oracle below is the code as it
 * stood on spike/three-lines-base (rent-posting-plans.ts @ 9043585), kept here
 * only to prove the lift returns exactly what it returned, line for line.
 */
const legacy = (() => {
  const amt = (n: number | null | undefined) => roundMoney(Math.max(0, n ?? 0));
  type Dims = { buildingId?: string | null; unitId?: string | null };
  const dims = (d: Dims) => ({
    ...(d.buildingId ? { buildingId: d.buildingId } : {}),
    ...(d.unitId ? { unitId: d.unitId } : {}),
  });
  const nonEmpty = (lines: JournalLineInput[]): JournalLineInput[] | null => {
    const kept = lines.filter((l) => amt(l.debit) > 0 || amt(l.credit) > 0);
    return kept.some((l) => amt(l.debit) > 0) && kept.some((l) => amt(l.credit) > 0) ? kept : null;
  };
  return {
    settlement(s: { damages: number; damagesOwnerId: string | null; retainedByCompany: number; unitId?: string | null; buildingId?: string | null }) {
      const damages = amt(s.damages);
      const retained = amt(s.retainedByCompany);
      const total = roundMoney(damages + retained);
      if (total <= 0) return null;
      const d = dims(s);
      return nonEmpty([
        { accountKey: "SECURITY_DEPOSITS_HELD", debit: total, ...d },
        s.damagesOwnerId
          ? { accountKey: "OWNER_FUNDS_PAYABLE", credit: damages, ownerId: s.damagesOwnerId, ...d }
          : { accountKey: "OTHER_INCOME", credit: damages, ...d },
        { accountKey: "OTHER_INCOME", credit: retained, ...d },
      ]);
    },
    refund(r: { accountId: string; amount: number; unitId?: string | null; buildingId?: string | null }) {
      const amount = amt(r.amount);
      if (amount <= 0) return null;
      const d = dims(r);
      return [
        { accountKey: "SECURITY_DEPOSITS_HELD", debit: amount, ...d },
        { cashAndBankAccountId: r.accountId, credit: amount, ...d },
      ];
    },
  };
})();

const balanced = (lines: JournalLineInput[]) =>
  roundMoney(lines.reduce((s, l) => s + (l.debit ?? 0), 0)) === roundMoney(lines.reduce((s, l) => s + (l.credit ?? 0), 0));

describe("the lift is byte-identical for PM", () => {
  const amounts = [0, -5, 0.004, 0.005, 0.01, 12.345, 100, 375, 1e6 + 0.01, Number.NaN];
  const dimsCases = [{}, { unitId: "u1" }, { buildingId: "b1", unitId: "u1" }, { buildingId: null, unitId: null }];

  it("planDepositSettlementJournal returns exactly what it did on the base", () => {
    let cases = 0;
    for (const damages of amounts)
      for (const retainedByCompany of amounts)
        for (const damagesOwnerId of [null, "o1"])
          for (const d of dimsCases) {
            const input = { damages, retainedByCompany, damagesOwnerId, ...d };
            expect(JSON.stringify(planDepositSettlementJournal(input))).toBe(JSON.stringify(legacy.settlement(input)));
            cases++;
          }
    expect(cases).toBe(800);
  });

  it("planSecurityDepositRefundJournal returns exactly what it did on the base", () => {
    for (const amount of amounts)
      for (const d of dimsCases) {
        const input = { accountId: "cash", amount, ...d };
        expect(JSON.stringify(planSecurityDepositRefundJournal(input))).toBe(JSON.stringify(legacy.refund(input)));
      }
  });
});

describe("held-deposit plans (module-neutral)", () => {
  const held = { ledgerAccountId: "la-held" };

  it("receipt: cash in, credited to the held liability", () => {
    const lines = planHeldDepositReceiptJournal({ held, accountId: "bank", amount: 2500, dims: { unitId: "u1" } })!;
    expect(lines).toEqual([
      { cashAndBankAccountId: "bank", debit: 2500, unitId: "u1" },
      { ledgerAccountId: "la-held", credit: 2500, unitId: "u1" },
    ]);
    expect(balanced(lines)).toBe(true);
  });

  it("refund: the held liability debited, cash out", () => {
    const lines = planHeldDepositRefundJournal({ held, accountId: "bank", amount: 2500 })!;
    expect(lines).toEqual([
      { ledgerAccountId: "la-held", debit: 2500 },
      { cashAndBankAccountId: "bank", credit: 2500 },
    ]);
  });

  it("release: the held liability debited by the total of the named credits", () => {
    const lines = planHeldDepositReleaseJournal({
      held,
      credits: [
        { ledgerAccountId: "la-sellers", credit: 1999.99 },
        { ledgerAccountId: "la-other", credit: 0 },
        { ledgerAccountId: "la-other", credit: 0.01 },
      ],
    })!;
    expect(lines).toEqual([
      { ledgerAccountId: "la-held", debit: 2000 },
      { ledgerAccountId: "la-sellers", credit: 1999.99 },
      { ledgerAccountId: "la-other", credit: 0.01 },
    ]);
    expect(balanced(lines)).toBe(true);
  });

  it("nothing positive, nothing posted", () => {
    expect(planHeldDepositReceiptJournal({ held, accountId: "bank", amount: 0 })).toBeNull();
    expect(planHeldDepositRefundJournal({ held, accountId: "bank", amount: -1 })).toBeNull();
    expect(planHeldDepositReleaseJournal({ held, credits: [{ ledgerAccountId: "x", credit: 0 }] })).toBeNull();
  });

  it("a held deposit can never sit in an income (or any non-liability) built-in account", () => {
    for (const key of ["OTHER_INCOME", "RENT_INCOME", "SERVICE_FEE_INCOME", "RENT_RECEIVABLE", "CAPITAL"] as const) {
      expect(() => planHeldDepositReceiptJournal({ held: { accountKey: key }, accountId: "bank", amount: 1 })).toThrow(/liability/);
      expect(() => planHeldDepositRefundJournal({ held: { accountKey: key }, accountId: "bank", amount: 1 })).toThrow(/liability/);
      expect(() => planHeldDepositReleaseJournal({ held: { accountKey: key }, credits: [] })).toThrow(/liability/);
    }
    expect(planHeldDepositReceiptJournal({ held: { accountKey: "SECURITY_DEPOSITS_HELD" }, accountId: "bank", amount: 1 })).not.toBeNull();
  });

  it("needs exactly one held account reference, and a release takes credits only", () => {
    expect(() => planHeldDepositReceiptJournal({ held: {}, accountId: "bank", amount: 1 })).toThrow(/exactly one/);
    expect(() =>
      planHeldDepositRefundJournal({ held: { accountKey: "SECURITY_DEPOSITS_HELD", ledgerAccountId: "x" }, accountId: "bank", amount: 1 }),
    ).toThrow(/exactly one/);
    expect(() => planHeldDepositReleaseJournal({ held, credits: [{ ledgerAccountId: "x", debit: 5 }] })).toThrow(/credits only/);
  });
});
