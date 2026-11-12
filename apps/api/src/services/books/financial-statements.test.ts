import { describe, expect, it } from "vitest";
import { DEFAULT_CHART } from "./chart-of-accounts";
import {
  buildBalanceSheet,
  buildExpensesBreakdown,
  buildProfitAndLoss,
  buildTrialBalance,
  compareHealth,
  previousPeriod,
  type LedgerTotalsMap,
  type StatementAccount,
} from "./financial-statements";

const accounts: StatementAccount[] = [
  ...DEFAULT_CHART.map((a) => ({
    id: a.key,
    name: a.name,
    code: a.code,
    kind: a.kind,
    systemKey: a.key,
    cashAndBankAccountId: null,
  })),
  { id: "cashbox", name: "Cash box", code: null, kind: "ASSET", systemKey: null, cashAndBankAccountId: "a1" },
  { id: "plumbing", name: "Plumbing", code: "5210", kind: "EXPENSE", systemKey: null, cashAndBankAccountId: null },
];

type Line = [string, number, number];
function totalsOf(entries: Line[][]): LedgerTotalsMap {
  const m: LedgerTotalsMap = new Map();
  for (const lines of entries) {
    for (const [id, debit, credit] of lines) {
      const t = m.get(id) ?? { debit: 0, credit: 0 };
      m.set(id, { debit: t.debit + debit, credit: t.credit + credit });
    }
  }
  return m;
}

/** A small PRNG so the "arbitrary" entries are the same on every run. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}

function randomBalancedEntries(seed: number, count: number): Line[][] {
  const next = rng(seed);
  const ids = accounts.map((a) => a.id);
  const entries: Line[][] = [];
  for (let i = 0; i < count; i++) {
    const n = 2 + Math.floor(next() * 3);
    const lines: Line[] = [];
    let cents = 0;
    for (let j = 0; j < n - 1; j++) {
      const amount = Math.round(next() * 100000) / 100;
      cents += Math.round(amount * 100);
      lines.push([ids[Math.floor(next() * ids.length)], amount, 0]);
    }
    lines.push([ids[Math.floor(next() * ids.length)], 0, cents / 100]);
    entries.push(lines);
  }
  return entries;
}

describe("buildBalanceSheet", () => {
  it("always balances for arbitrary balanced entries, with profit to date in equity", () => {
    for (const seed of [1, 7, 42, 99, 2026]) {
      const entries = randomBalancedEntries(seed, 60);
      const sheet = buildBalanceSheet({
        accounts,
        totals: totalsOf(entries),
        totalsBeforeYear: totalsOf(entries.slice(0, 20)),
      });
      expect(sheet.balanced).toBe(true);
      expect(sheet.difference).toBe(0);
      expect(sheet.totals.assets).toBe(sheet.totals.liabilitiesAndEquity);
    }
  });

  it("splits profit into earlier years and this year", () => {
    const earlier: Line[][] = [
      [["cashbox", 1000, 0], ["OPENING_BALANCES", 0, 1000]],
      [["RENT_RECEIVABLE", 500, 0], ["RENT_INCOME", 0, 500]],
    ];
    const thisYear: Line[][] = [
      [["REPAIRS_MAINTENANCE", 120, 0], ["cashbox", 0, 120]],
      [["cashbox", 300, 0], ["RENT_RECEIVABLE", 0, 300]],
      [["RENT_RECEIVABLE", 200, 0], ["SECURITY_DEPOSITS_HELD", 0, 200]],
    ];
    const sheet = buildBalanceSheet({
      accounts,
      totals: totalsOf([...earlier, ...thisYear]),
      totalsBeforeYear: totalsOf(earlier),
    });
    expect(sheet.assets.total).toBe(1580); // cash 1180 + receivable 400
    expect(sheet.liabilities.total).toBe(200);
    expect(sheet.equity.profitOfEarlierYears).toBe(500);
    expect(sheet.equity.profitThisYear).toBe(-120);
    expect(sheet.equity.total).toBe(1380);
    expect(sheet.balanced).toBe(true);
    expect(sheet.assets.rows.map((r) => r.name)).toEqual(["Cash box", "Tenant Receivable"]);
  });

  it("shows the difference when the totals do not balance", () => {
    const sheet = buildBalanceSheet({
      accounts,
      totals: totalsOf([[["cashbox", 10, 0]]]),
      totalsBeforeYear: new Map(),
    });
    expect(sheet.balanced).toBe(false);
    expect(sheet.difference).toBe(10);
  });
});

describe("buildTrialBalance", () => {
  it("total debits equal total credits for balanced entries", () => {
    const tb = buildTrialBalance(accounts, totalsOf(randomBalancedEntries(5, 80)));
    expect(tb.balanced).toBe(true);
    expect(tb.totals.debit).toBe(tb.totals.credit);
  });

  it("puts each account's net in one column and skips untouched accounts", () => {
    const tb = buildTrialBalance(
      accounts,
      totalsOf([
        [["cashbox", 100, 0], ["RENT_RECEIVABLE", 0, 100]],
        [["RENT_RECEIVABLE", 250, 0], ["RENT_INCOME", 0, 250]],
      ]),
    );
    expect(tb.rows.map((r) => [r.name, r.debit, r.credit])).toEqual([
      ["Cash box", 100, 0],
      ["Tenant Receivable", 150, 0],
      ["Rent Income", 0, 250],
    ]);
    expect(tb.rows[1]).toMatchObject({ totalDebit: 250, totalCredit: 100 });
  });
});

describe("buildProfitAndLoss", () => {
  const period: Line[][] = [
    // Rent on a Company Unit, Owner rent (liability, not income), a deposit (liability).
    [["RENT_RECEIVABLE", 1500, 0], ["RENT_INCOME", 0, 500], ["UNCOLLECTED_OWNER_RENT", 0, 700], ["SECURITY_DEPOSITS_HELD", 0, 300]],
    // Collected Owner rent less the Service Fee.
    [["UNCOLLECTED_OWNER_RENT", 700, 0], ["OWNER_FUNDS_PAYABLE", 0, 630], ["SERVICE_FEE_INCOME", 0, 70]],
    [["OWNER_RECEIVABLE", 40, 0], ["OWNER_SERVICE_CHARGE_INCOME", 0, 40]],
    [["RENT_RECEIVABLE", 90, 0], ["UTILITY_INCOME", 0, 90]],
    [["UTILITY_PURCHASES", 60, 0], ["OWED_TO_UTILITY_PROVIDERS", 0, 60]],
    [["cashbox", 25, 0], ["SHOP_SALES", 0, 25], ["COST_OF_SHOP_SALES", 15, 0], ["STOCK_SHOP", 0, 15]],
    [["STOCK_LOSSES", 4, 0], ["STOCK_SUPPLIES", 0, 4]],
    [["plumbing", 100, 0], ["cashbox", 0, 100]],
    // Salary advance is an asset, recovered into Salaries only once.
    [["SALARY_ADVANCES", 50, 0], ["cashbox", 0, 50]],
    [["SALARIES", 50, 0], ["SALARY_ADVANCES", 0, 50]],
  ];

  it("counts only income and expenses: no deposits, no Owner rent, advances once", () => {
    const pnl = buildProfitAndLoss({ accounts, totals: totalsOf(period) });
    expect(pnl.revenue.rows.map((r) => [r.name, r.amount])).toEqual([
      ["Rent Income", 500],
      ["Service Fee Income", 70],
      ["Owner Service Charge Income", 40],
      ["Service Income", 90],
      ["Shop Sales", 25],
    ]);
    expect(pnl.revenue.total).toBe(725);
    expect(pnl.costOfSales.total).toBe(15);
    expect(pnl.grossProfit.amount).toBe(710);
    expect(pnl.expenses.rows.map((r) => [r.name, r.amount])).toEqual([
      ["Plumbing", 100],
      ["Salaries", 50],
      ["Service Purchases", 60],
      ["Stock Losses", 4],
    ]);
    expect(pnl.netProfit.amount).toBe(496);
    expect(pnl.highlights).toEqual({
      serviceFees: 70,
      ownerServiceCharges: 40,
      utilityProfit: 30,
      shopGrossProfit: 10,
      stockLosses: 4,
    });
    expect(pnl.netProfit.previous).toBeNull();
  });

  it("compares with the previous period line by line", () => {
    const pnl = buildProfitAndLoss({
      accounts,
      totals: totalsOf(period),
      previousTotals: totalsOf([[["cashbox", 80, 0], ["OTHER_INCOME", 0, 80]]]),
    });
    expect(pnl.revenue.rows.find((r) => r.name === "Other Income")).toMatchObject({ amount: 0, previous: 80 });
    expect(pnl.revenue.rows.find((r) => r.name === "Rent Income")).toMatchObject({ amount: 500, previous: 0 });
    expect(pnl.netProfit.previous).toBe(80);
  });

  it("net profit equals the change in equity it causes on the Balance Sheet", () => {
    const entries = randomBalancedEntries(11, 40);
    const pnl = buildProfitAndLoss({ accounts, totals: totalsOf(entries) });
    const sheet = buildBalanceSheet({ accounts, totals: totalsOf(entries), totalsBeforeYear: new Map() });
    expect(sheet.equity.profitThisYear).toBe(pnl.netProfit.amount);
  });
});

describe("previousPeriod", () => {
  it("steps back whole months for month periods", () => {
    expect(previousPeriod("2026-10-01", "2026-10-31")).toEqual({ from: "2026-09-01", to: "2026-09-30" });
    expect(previousPeriod("2026-01-01", "2026-03-31")).toEqual({ from: "2025-10-01", to: "2025-12-31" });
    expect(previousPeriod("2026-01-01", "2026-12-31")).toEqual({ from: "2025-01-01", to: "2025-12-31" });
  });
  it("steps back the same number of days otherwise", () => {
    expect(previousPeriod("2026-10-05", "2026-10-14")).toEqual({ from: "2026-09-25", to: "2026-10-04" });
  });
});

describe("buildExpensesBreakdown", () => {
  it("groups expense lines by category and Building, net of reversals", () => {
    const out = buildExpensesBreakdown({
      accounts,
      categoryNames: new Map([["REPAIRS_MAINTENANCE", ["Repairs", "Maintenance"]]]),
      buildingNames: new Map([["b1", "Tower A"], ["b2", "Block B"]]),
      lines: [
        { ledgerAccountId: "REPAIRS_MAINTENANCE", buildingId: "b1", debit: 100, credit: 0 },
        { ledgerAccountId: "REPAIRS_MAINTENANCE", buildingId: "b2", debit: 40, credit: 0 },
        { ledgerAccountId: "plumbing", buildingId: "b1", debit: 60, credit: 0 },
        { ledgerAccountId: "SALARIES", buildingId: null, debit: 200, credit: 0 },
        { ledgerAccountId: "SALARIES", buildingId: null, debit: 0, credit: 50 },
        { ledgerAccountId: "cashbox", buildingId: "b1", debit: 0, credit: 100 }, // not an expense
      ],
    });
    expect(out.total).toBe(350);
    expect(out.byCategory.map((c) => [c.name, c.amount, c.share])).toEqual([
      ["Salaries", 150, 42.9],
      ["Repairs & Maintenance", 140, 40],
      ["Plumbing", 60, 17.1],
    ]);
    expect(out.byCategory[1].categoryNames).toEqual(["Repairs", "Maintenance"]);
    expect(out.byBuilding.map((b) => [b.name, b.amount])).toEqual([
      ["Tower A", 160],
      ["Block B", 40],
      ["Company-wide (no Building)", 150],
    ]);
    expect(out.byBuilding[0].categories.map((c) => c.name)).toEqual(["Repairs & Maintenance", "Plumbing"]);
  });
});

describe("compareHealth", () => {
  it("passes within one cent and flags anything larger with its amount", () => {
    const { rows, mismatches } = compareHealth([
      { key: "a", label: "Cash box", expected: 100, actual: 100 },
      { key: "b", label: "Stock", expected: 2.0, actual: 2.01 },
      { key: "c", label: "Owner Funds Payable", expected: 630, actual: 620.5 },
      { key: "d", label: "Float noise", expected: 0.1 + 0.2, actual: 0.3 },
    ]);
    expect(rows.map((r) => [r.key, r.ok, r.difference])).toEqual([
      ["a", true, 0],
      ["b", true, 0.01],
      ["c", false, -9.5],
      ["d", true, 0],
    ]);
    expect(mismatches).toBe(1);
  });
});
