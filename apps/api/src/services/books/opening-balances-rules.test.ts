import { describe, expect, it } from "vitest";
import { allocatePaymentsChronologically, emptyCharges, overpaidCharges, type ChargeAmounts, type PaymentChargeFields } from "@/services/financial/charges";
import { normalizeJournalLines } from "./journal-rules";
import {
  balanceAtStartFromNow,
  batchValueAtStart,
  capSources,
  depositHeldAtStart,
  documentOpenAtStart,
  invoiceOpenAtStart,
  planOpeningBalances,
  type OpeningLineDraft,
} from "./opening-balances-rules";

const start = new Date("2026-10-01T00:00:00Z");
const d = (s: string) => new Date(`${s}T09:00:00Z`);

const draft = (over: Partial<OpeningLineDraft> & Pick<OpeningLineDraft, "key" | "amount">): OpeningLineDraft => ({
  label: over.key,
  group: "ASSET",
  side: "DEBIT",
  ref: { accountKey: "RENT_RECEIVABLE" },
  sources: [],
  sourceCount: 0,
  notes: [],
  ...over,
});

const drafts = (): OpeningLineDraft[] => [
  draft({ key: "cash:a1", amount: 1000, ref: { cashAndBankAccountId: "a1" } }),
  draft({ key: "RENT_RECEIVABLE", amount: 450.5 }),
  draft({ key: "STOCK_SUPPLIES", amount: 0, ref: { accountKey: "STOCK_SUPPLIES" } }),
  draft({
    key: "OWNER_FUNDS_PAYABLE",
    amount: 300,
    group: "LIABILITY",
    side: "CREDIT",
    ref: { accountKey: "OWNER_FUNDS_PAYABLE" },
  }),
  draft({
    key: "SECURITY_DEPOSITS_HELD",
    amount: 200,
    group: "LIABILITY",
    side: "CREDIT",
    ref: { accountKey: "SECURITY_DEPOSITS_HELD" },
  }),
];

describe("planOpeningBalances", () => {
  it("puts the difference between assets and liabilities on Opening Balances equity", () => {
    const plan = planOpeningBalances(drafts());
    expect(plan.totals).toEqual({ debit: 1450.5, credit: 500 });
    expect(plan.equity).toEqual({ side: "CREDIT", amount: 950.5 });
    const { total } = normalizeJournalLines(plan.journalLines); // throws unless balanced
    expect(total).toBe(1450.5);
    expect(plan.journalLines.find((l) => l.accountKey === "OPENING_BALANCES")).toMatchObject({ credit: 950.5 });
    // Zero lines are kept on screen but not posted.
    expect(plan.lines.map((l) => l.key)).toContain("STOCK_SUPPLIES");
    expect(plan.journalLines.some((l) => l.accountKey === "STOCK_SUPPLIES")).toBe(false);
  });

  it("debits Opening Balances when liabilities are larger", () => {
    const plan = planOpeningBalances(drafts(), { "cash:a1": 10, RENT_RECEIVABLE: 0 });
    expect(plan.equity).toEqual({ side: "DEBIT", amount: 490 });
    expect(normalizeJournalLines(plan.journalLines).total).toBe(500);
  });

  it("applies edits, marks them, and posts a negative amount on the other side", () => {
    const plan = planOpeningBalances(drafts(), { "cash:a1": "-25.26", OWNER_FUNDS_PAYABLE: 300 });
    const cash = plan.lines.find((l) => l.key === "cash:a1")!;
    expect(cash).toMatchObject({ suggested: 1000, amount: -25.26, edited: true });
    expect(plan.lines.find((l) => l.key === "OWNER_FUNDS_PAYABLE")!.edited).toBe(false);
    expect(plan.journalLines.find((l) => l.cashAndBankAccountId === "a1")).toMatchObject({ credit: 25.26 });
    expect(() => normalizeJournalLines(plan.journalLines)).not.toThrow();
  });

  it("refuses an edit with more than two decimals, never rounds it", () => {
    expect(() => planOpeningBalances(drafts(), { "cash:a1": "-25.256" })).toThrow(/at most two decimals/);
    expect(() => planOpeningBalances(drafts(), { RENT_RECEIVABLE: 100.005 })).toThrow(/at most two decimals/);
  });

  it("needs no equity line when it already balances, and posts nothing when all are zero", () => {
    const balanced = planOpeningBalances(drafts(), { "cash:a1": 49.5 });
    expect(balanced.equity).toBeNull();
    expect(normalizeJournalLines(balanced.journalLines).total).toBe(500);

    const empty = planOpeningBalances(drafts().map((x) => ({ ...x, amount: 0 })));
    expect(empty.journalLines).toEqual([]);
    expect(empty.equity).toBeNull();
  });

  it("refuses unknown lines and non-numbers", () => {
    expect(() => planOpeningBalances(drafts(), { NOPE: 1 })).toThrow(/Unknown/);
    expect(() => planOpeningBalances(drafts(), { RENT_RECEIVABLE: "abc" })).toThrow(/number/);
  });

  it("balances in cents whatever the fractions", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      draft({ key: `cash:${i}`, amount: 0.1 + i * 0.07, ref: { cashAndBankAccountId: String(i) } }),
    );
    const plan = planOpeningBalances(many);
    expect(() => normalizeJournalLines(plan.journalLines)).not.toThrow();
  });
});

describe("open amounts at the start", () => {
  it("a document is open by its total less payments before the start", () => {
    expect(
      documentOpenAtStart(
        100,
        [
          { amount: 30, paidAt: d("2026-09-10") },
          { amount: 50, paidAt: d("2026-10-02") }, // after: still owed at the start
        ],
        start,
      ),
    ).toBe(70);
    expect(documentOpenAtStart(100, [{ amount: 130, paidAt: d("2026-09-10") }], start)).toBe(0);
  });

  // pm splits each Payment across the Invoice's charges in paid order and hands the
  // split over (P2-1 slice 5, `RentPaymentForBooks.charges`); the rule sums the
  // splits of the Payments before the start.
  const split = (charges: ChargeAmounts, payments: (PaymentChargeFields & { id: string; paidAt: Date })[]) => {
    const ordered = [...payments].sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
    const splits = allocatePaymentsChronologically(charges, ordered);
    return payments.map((p) => ({ paidAt: p.paidAt, charges: splits.get(p.id)! }));
  };

  it("an Invoice's open charges follow the Payments' splits", () => {
    const charges = { ...emptyCharges(), RENT: 500, SECURITY_DEPOSIT: 300, WATER: 20 };
    const open = invoiceOpenAtStart({
      charges,
      start,
      payments: split(charges, [
        // Stored split: deposit first.
        { id: "p1", amount: 350, allocatedDeposit: 300, allocatedRent: 50, paidAt: d("2026-09-05") },
        // Legacy (no split): rent first against what is left.
        { id: "p2", amount: 100, paidAt: d("2026-09-20") },
        { id: "p3", amount: 370, allocatedRent: 350, allocatedDeposit: 0, allocatedWater: 20, paidAt: d("2026-10-03") },
      ]),
    });
    expect(open.byCharge).toMatchObject({ RENT: 350, SECURITY_DEPOSIT: 0, WATER: 20 });
    expect(open.total).toBe(370);
  });

  it("a split that paid a charge twice is reported, not corrected", () => {
    // INV-26-0868: deposit 600 + rent 600, two payments both recorded as "deposit 600".
    const charges = { ...emptyCharges(), RENT: 600, SECURITY_DEPOSIT: 600 };
    const payments = [
      { id: "a", amount: 600, allocatedRent: 0, allocatedDeposit: 600, paidAt: d("2026-09-02") },
      { id: "b", amount: 600, allocatedRent: 0, allocatedDeposit: 600, paidAt: d("2026-09-03") },
    ];
    const open = invoiceOpenAtStart({ charges, start: new Date(8.64e15), payments: split(charges, payments) });
    expect(open.byCharge).toMatchObject({ RENT: 600, SECURITY_DEPOSIT: 0 });
    expect(overpaidCharges(charges, payments)).toEqual([{ type: "SECURITY_DEPOSIT", billed: 600, paid: 1200 }]);
    expect(overpaidCharges(charges, [payments[0], { ...payments[1], allocatedRent: 600, allocatedDeposit: 0 }])).toEqual([]);
  });

  it("a Security Deposit is held as invoiced less applied, deducted and refunded", () => {
    expect(depositHeldAtStart({ invoiced: 300, appliedToRent: 50, deducted: 40, refunded: 0 })).toBe(210);
    expect(depositHeldAtStart({ invoiced: 300, appliedToRent: 100, deducted: 0, refunded: 250 })).toBe(0);
  });

  it("a running balance at the start is the balance now less what posted since", () => {
    expect(balanceAtStartFromNow(1200.1, 200.2)).toBe(999.9);
    expect(balanceAtStartFromNow(0, 50)).toBe(-50);
  });

  it("a batch is worth what was left at the start × its cost", () => {
    expect(batchValueAtStart({ quantityReceived: 10, drawnBeforeStart: 4, costPerUnit: 0.3333 })).toBe(2);
    expect(batchValueAtStart({ quantityReceived: 3, drawnBeforeStart: 5, costPerUnit: 2 })).toBe(0);
  });

  it("sources are sorted largest first, zero ones dropped, and capped", () => {
    const out = capSources(
      [
        { id: "a", label: "a", amount: 5 },
        { id: "b", label: "b", amount: -50 },
        { id: "c", label: "c", amount: 0 },
        { id: "d", label: "d", amount: 20 },
      ],
      2,
    );
    expect(out.sources.map((s) => s.id)).toEqual(["b", "d"]);
    expect(out.sourceCount).toBe(3);
  });
});
