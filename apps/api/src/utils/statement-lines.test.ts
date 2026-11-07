import { describe, expect, it } from "vitest";
import { assembleStatement, sortStatementEntries, type StatementEntry } from "./statement-lines";

const round2 = (n: number) => Math.round(n * 100) / 100;
const e = (day: number, debit: number, credit: number, reference = `r${day}`): StatementEntry => ({
  date: new Date(Date.UTC(2025, 0, day)),
  description: reference,
  reference,
  debit,
  credit,
});

/** PM's tenant-statement loop before the lift, verbatim. */
function tenantLoopBefore(opening: number, entries: StatementEntry[]) {
  let running = opening;
  let totalDebit = 0;
  let totalCredit = 0;
  const balances: number[] = [];
  for (const x of entries) {
    totalDebit += x.debit;
    totalCredit += x.credit;
    running = round2(running + x.debit - x.credit);
    balances.push(running);
  }
  return { balances, closing: running, totalDebit: round2(totalDebit), totalCredit: round2(totalCredit) };
}

/** PM's recalculateOwnerRunningBalances loop before the lift, verbatim (credit-normal). */
function ownerLoopBefore(rows: { credit: boolean; amount: number }[]) {
  let balance = 0;
  return rows.map((r) => {
    const delta = r.credit ? r.amount : -r.amount;
    balance = Math.round((balance + delta) * 100) / 100;
    return balance;
  });
}

// Deterministic pseudo-random amounts, some not exactly two-decimal.
function* amounts(seed: number) {
  let x = seed;
  for (;;) {
    x = (x * 1103515245 + 12345) % 2147483648;
    yield (x % 1000000) / (x % 7 === 0 ? 1000 : 100);
  }
}

describe("statement-lines: the lift reproduces PM's arithmetic exactly", () => {
  it("tenant statement (debit-normal, round2 each step): identical to the loop it replaced, 2000 lines", () => {
    const g = amounts(7);
    const entries = Array.from({ length: 2000 }, (_, i) => (i % 3 === 0 ? e(1 + (i % 28), 0, g.next().value as number) : e(1 + (i % 28), g.next().value as number, 0)));
    const before = tenantLoopBefore(123.45, entries);
    const after = assembleStatement(123.45, entries, { round: round2 });
    expect(after.lines.map((l) => l.balance)).toEqual(before.balances);
    expect(after.closingBalance).toBe(before.closing);
    expect(after.totalDebit).toBe(before.totalDebit);
    expect(after.totalCredit).toBe(before.totalCredit);
    // Bit-for-bit, not just ==.
    expect(after.lines.map((l) => Object.is(l.balance, before.balances[after.lines.indexOf(l)])).every(Boolean)).toBe(true);
  });

  it("owner ledger (credit-normal, round2 each step): identical to recalculateOwnerRunningBalances' loop, 2000 rows", () => {
    const g = amounts(11);
    const rows = Array.from({ length: 2000 }, (_, i) => ({ credit: i % 4 !== 1, amount: g.next().value as number }));
    const before = ownerLoopBefore(rows);
    const after = assembleStatement(
      0,
      rows.map((r) => ({ ...e(1, r.credit ? 0 : r.amount, r.credit ? r.amount : 0) })),
      { normal: "CREDIT", round: round2 },
    );
    after.lines.forEach((l, i) => expect(Object.is(l.balance, before[i])).toBe(true));
  });

  it("integer minor units (assoc): exact, no rounding needed; an empty period closes on the opening balance", () => {
    const s = assembleStatement(1000, [e(1, 33333, 0), e(2, 0, 10000), e(3, 0, 40001)]);
    expect(s.lines.map((l) => l.balance)).toEqual([34333, 24333, -15668]);
    expect([s.totalDebit, s.totalCredit, s.closingBalance]).toEqual([33333, 50001, -15668]);
    expect(assembleStatement(-5, [])).toEqual({ openingBalance: -5, closingBalance: -5, totalDebit: 0, totalCredit: 0, lines: [] });
  });

  it("sortStatementEntries is by date and stable on ties (a levy given first stays before the payment on the same day)", () => {
    const sorted = sortStatementEntries([e(5, 1, 0, "late"), e(2, 1, 0, "levy"), e(2, 0, 1, "payment"), e(1, 1, 0, "early")]);
    expect(sorted.map((x) => x.reference)).toEqual(["early", "levy", "payment", "late"]);
  });
});
