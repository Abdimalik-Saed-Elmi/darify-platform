import { describe, expect, it } from "vitest";
import {
  accountBalance,
  booksGate,
  JournalRuleError,
  normalBalanceSide,
  normalizeJournalLines,
  planBooksStartDate,
  booksStartInstant,
  reverseLines,
  runningBalances,
  sameLines,
} from "./journal-rules";

const dr = (account: string, debit: number) => ({ account, debit, credit: 0 });
const cr = (account: string, credit: number) => ({ account, debit: 0, credit });

describe("normalizeJournalLines", () => {
  it("accepts a balanced entry and returns its total", () => {
    const out = normalizeJournalLines([dr("expense", 40), cr("cash", 40)]);
    expect(out.total).toBe(40);
    expect(out.lines).toHaveLength(2);
  });

  it("rounds to cents and compares in cents (0.1 + 0.2 = 0.3)", () => {
    const out = normalizeJournalLines([dr("a", 0.1), dr("b", 0.2), cr("c", 0.3)]);
    expect(out.total).toBe(0.3);
    expect(out.lines.map((l) => l.debit + l.credit)).toEqual([0.1, 0.2, 0.3]);
  });

  it("refuses an unbalanced entry", () => {
    expect(() => normalizeJournalLines([dr("a", 10), cr("b", 9.99)])).toThrow(
      /does not balance/,
    );
  });

  it("refuses fewer than two lines", () => {
    expect(() => normalizeJournalLines([dr("a", 10)])).toThrow(JournalRuleError);
  });

  it("refuses negative amounts", () => {
    expect(() => normalizeJournalLines([dr("a", -10), cr("b", -10)])).toThrow(/negative/);
  });

  it("refuses a line with both a debit and a credit", () => {
    expect(() =>
      normalizeJournalLines([{ account: "a", debit: 5, credit: 5 }, dr("b", 1), cr("c", 1)]),
    ).toThrow(/either a debit or a credit/);
  });

  it("drops zero lines, then refuses an entry that is all zero", () => {
    expect(normalizeJournalLines([dr("a", 5), cr("b", 5), dr("c", 0)]).lines).toHaveLength(2);
    expect(() => normalizeJournalLines([dr("a", 0), cr("b", 0)])).toThrow(JournalRuleError);
  });

  it("refuses non-finite amounts", () => {
    expect(() => normalizeJournalLines([dr("a", Number.NaN), cr("b", 1)])).toThrow(JournalRuleError);
  });

  it("needs at least one debit and one credit", () => {
    expect(() => normalizeJournalLines([dr("a", 5), dr("b", -0)])).toThrow(JournalRuleError);
  });
});

describe("booksGate", () => {
  const start = new Date("2026-10-01T00:00:00Z");
  it("skips everything until the Books Start Date is set", () => {
    expect(booksGate(new Date("2026-10-05"), null)).toEqual({
      post: false,
      reason: "BOOKS_NOT_STARTED",
    });
  });
  it("skips events dated before it", () => {
    expect(booksGate(new Date("2026-09-30T23:59:59Z"), start)).toEqual({
      post: false,
      reason: "BEFORE_BOOKS_START",
    });
  });
  it("posts events on or after it", () => {
    expect(booksGate(start, start)).toEqual({ post: true });
    expect(booksGate(new Date("2026-11-01"), start)).toEqual({ post: true });
  });
  it("refuses an invalid date", () => {
    expect(() => booksGate(new Date("nope"), start)).toThrow(JournalRuleError);
  });
});

describe("planBooksStartDate", () => {
  const now = new Date("2026-10-07T10:00:00Z");
  const timeZone = "Africa/Mogadishu";
  it("stores the day as its date label, UTC midnight (Brief 15 A, R10-G3(a)); the books open at the Company's midnight on it", () => {
    const out = planBooksStartDate({ date: "2026-10-01", now, hasEntries: false, timeZone });
    expect(out.toISOString()).toBe("2026-10-01T00:00:00.000Z");
    // Africa/Mogadishu is UTC+3: midnight there is 21:00 UTC the day before.
    expect(booksStartInstant(out, timeZone).toISOString()).toBe("2026-09-30T21:00:00.000Z");
    expect(booksStartInstant(out, "America/New_York").toISOString()).toBe("2026-10-01T04:00:00.000Z");
    expect(booksStartInstant(out, "UTC").toISOString()).toBe("2026-10-01T00:00:00.000Z");
  });
  it("tomorrow, by the Company's clock, is still allowed; the day after is the future (the tolerance it always had)", () => {
    // 22:30Z on 7 October is 01:30 on 8 October in Mogadishu: 9 October is tomorrow there.
    const late = new Date("2026-10-07T22:30:00Z");
    expect(planBooksStartDate({ date: "2026-10-09", now: late, hasEntries: false, timeZone }).toISOString()).toBe("2026-10-09T00:00:00.000Z");
    expect(() => planBooksStartDate({ date: "2026-10-10", now: late, hasEntries: false, timeZone })).toThrow(/future/);
    expect(() => planBooksStartDate({ date: "2026-10-09", now: late, hasEntries: false, timeZone: "UTC" })).toThrow(/future/);
  });
  it("refuses a missing or malformed date", () => {
    expect(() => planBooksStartDate({ date: "", now, hasEntries: false, timeZone })).toThrow(JournalRuleError);
    expect(() => planBooksStartDate({ date: "01/10/2026", now, hasEntries: false, timeZone })).toThrow(
      JournalRuleError,
    );
  });
  it("refuses a future date", () => {
    expect(() => planBooksStartDate({ date: "2026-12-01", now, hasEntries: false, timeZone })).toThrow(
      /future/,
    );
  });
  it("is locked once anything has posted", () => {
    expect(() => planBooksStartDate({ date: "2026-10-01", now, hasEntries: true, timeZone })).toThrow(
      /locked/,
    );
  });
});

describe("normal balance by kind", () => {
  it("assets and expenses are debit-normal; the rest credit-normal", () => {
    expect(normalBalanceSide("ASSET")).toBe("DEBIT");
    expect(normalBalanceSide("EXPENSE")).toBe("DEBIT");
    expect(normalBalanceSide("LIABILITY")).toBe("CREDIT");
    expect(normalBalanceSide("EQUITY")).toBe("CREDIT");
    expect(normalBalanceSide("REVENUE")).toBe("CREDIT");
  });
  it("balance is positive on the normal side", () => {
    expect(accountBalance("ASSET", { debit: 100, credit: 30 })).toBe(70);
    expect(accountBalance("REVENUE", { debit: 10, credit: 50.5 })).toBe(40.5);
    expect(accountBalance("LIABILITY", { debit: 80, credit: 50 })).toBe(-30);
    expect(accountBalance("EXPENSE", { debit: 0.1, credit: 0 })).toBe(0.1);
  });
});

describe("runningBalances", () => {
  it("adds each line on the account's normal side, from an opening amount", () => {
    const rows = runningBalances(
      "ASSET",
      [
        { debit: 100, credit: 0 },
        { debit: 0, credit: 40 },
        { debit: 0.1, credit: 0 },
      ],
      10,
    );
    expect(rows.map((r) => r.runningBalance)).toEqual([110, 70, 70.1]);
  });
  it("credit-normal accounts grow with credits", () => {
    const rows = runningBalances("LIABILITY", [
      { debit: 0, credit: 500 },
      { debit: 200, credit: 0 },
    ]);
    expect(rows.map((r) => r.runningBalance)).toEqual([500, 300]);
  });
});

describe("reverseLines / sameLines", () => {
  it("swaps debits and credits", () => {
    expect(reverseLines([dr("a", 5), cr("b", 5)])).toEqual([cr("a", 5), dr("b", 5)]);
  });
  it("compares lines by account, amounts and dimensions, ignoring order", () => {
    const a = [
      { ledgerAccountId: "x", debit: 5, credit: 0, buildingId: "b1" },
      { ledgerAccountId: "y", debit: 0, credit: 5 },
    ];
    expect(sameLines(a, [a[1], a[0]])).toBe(true);
    expect(sameLines(a, [{ ...a[0], buildingId: "b2" }, a[1]])).toBe(false);
    expect(sameLines(a, [{ ...a[0], debit: 6 }, { ...a[1], credit: 6 }])).toBe(false);
    expect(sameLines(a, [a[0]])).toBe(false);
  });
});
