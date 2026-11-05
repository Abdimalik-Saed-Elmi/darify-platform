/**
 * Reading the books (pure, no Prisma): Trial Balance, Balance Sheet, Profit &
 * Loss, Expenses by category and Building, and the health check that compares
 * each subledger with its Ledger Account. Built from Σ debit/credit per Ledger
 * Account (`getLedgerTotals`); every sum is done in integer cents.
 */
import { SYSTEM_ACCOUNT } from "./chart-of-accounts";
import { normalBalanceSide, toCents, type LedgerAccountKind } from "./journal-rules";

export type StatementAccount = {
  id: string;
  name: string;
  code: string | null;
  kind: LedgerAccountKind;
  systemKey: string | null;
  cashAndBankAccountId: string | null;
};

export type LedgerTotalsMap = Map<string, { debit: number; credit: number }>;

const ZERO = { debit: 0, credit: 0 };

/** Net balance in cents on the account's normal side. */
const balanceCents = (kind: LedgerAccountKind, totals: LedgerTotalsMap, id: string) => {
  const t = totals.get(id) ?? ZERO;
  const net = toCents(t.debit) - toCents(t.credit);
  return normalBalanceSide(kind) === "DEBIT" ? net : -net;
};

const fromCents = (c: number) => c / 100;

const sortKey = (a: StatementAccount) =>
  a.cashAndBankAccountId ? `0000 ${a.name.toLowerCase()}` : `${a.code ?? "9999"} ${a.name.toLowerCase()}`;
const byCode = (a: StatementAccount, b: StatementAccount) => sortKey(a).localeCompare(sortKey(b));

export type StatementRow = {
  ledgerAccountId: string;
  name: string;
  code: string | null;
  systemKey: string | null;
  amount: number;
};

function rowsOf(
  accounts: StatementAccount[],
  kind: LedgerAccountKind,
  totals: LedgerTotalsMap,
  filter: (a: StatementAccount) => boolean = () => true,
): { rows: StatementRow[]; totalCents: number } {
  let totalCents = 0;
  const rows: StatementRow[] = [];
  for (const a of accounts.filter((x) => x.kind === kind && filter(x)).sort(byCode)) {
    const cents = balanceCents(kind, totals, a.id);
    totalCents += cents;
    if (cents === 0) continue;
    rows.push({ ledgerAccountId: a.id, name: a.name, code: a.code, systemKey: a.systemKey, amount: fromCents(cents) });
  }
  return { rows, totalCents };
}

/** Σ revenue − Σ expenses, in cents. */
function profitCents(accounts: StatementAccount[], totals: LedgerTotalsMap): number {
  return (
    rowsOf(accounts, "REVENUE", totals).totalCents - rowsOf(accounts, "EXPENSE", totals).totalCents
  );
}

// --------------------------------------------------------- Trial Balance

export type TrialBalanceRow = {
  ledgerAccountId: string;
  name: string;
  code: string | null;
  kind: LedgerAccountKind;
  systemKey: string | null;
  cashAndBankAccountId: string | null;
  /** Σ debits / credits posted up to the date. */
  totalDebit: number;
  totalCredit: number;
  /** The net balance in its column. */
  debit: number;
  credit: number;
};

export type TrialBalance = {
  rows: TrialBalanceRow[];
  totals: { debit: number; credit: number };
  difference: number;
  balanced: boolean;
};

const KIND_ORDER: LedgerAccountKind[] = ["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"];

/** Every Ledger Account with activity: its net balance as a debit or a credit; the columns must agree. */
export function buildTrialBalance(accounts: StatementAccount[], totals: LedgerTotalsMap): TrialBalance {
  let debitCents = 0;
  let creditCents = 0;
  const rows: TrialBalanceRow[] = [];
  for (const kind of KIND_ORDER) {
    for (const a of accounts.filter((x) => x.kind === kind).sort(byCode)) {
      const t = totals.get(a.id) ?? ZERO;
      if (toCents(t.debit) === 0 && toCents(t.credit) === 0) continue;
      const net = toCents(t.debit) - toCents(t.credit);
      if (net > 0) debitCents += net;
      else creditCents += -net;
      rows.push({
        ledgerAccountId: a.id,
        name: a.name,
        code: a.code,
        kind,
        systemKey: a.systemKey,
        cashAndBankAccountId: a.cashAndBankAccountId,
        totalDebit: fromCents(toCents(t.debit)),
        totalCredit: fromCents(toCents(t.credit)),
        debit: net > 0 ? fromCents(net) : 0,
        credit: net < 0 ? fromCents(-net) : 0,
      });
    }
  }
  return {
    rows,
    totals: { debit: fromCents(debitCents), credit: fromCents(creditCents) },
    difference: fromCents(debitCents - creditCents),
    balanced: debitCents === creditCents,
  };
}

// --------------------------------------------------------- Balance Sheet

export type BalanceSheet = {
  assets: { rows: StatementRow[]; total: number };
  liabilities: { rows: StatementRow[]; total: number };
  equity: {
    rows: StatementRow[];
    /** Profit of earlier years not yet moved to Retained Earnings. */
    profitOfEarlierYears: number;
    /** Profit from the start of the year to the date. */
    profitThisYear: number;
    total: number;
  };
  totals: { assets: number; liabilitiesAndEquity: number };
  difference: number;
  balanced: boolean;
};

/**
 * Assets = Liabilities + Equity as of a date. Revenue and expense accounts are
 * never closed, so profit to date is shown in equity: profit of earlier years
 * (the Retained Earnings concept) and profit of the current year.
 * `totalsBeforeYear` are the totals up to just before the year began.
 */
export function buildBalanceSheet(input: {
  accounts: StatementAccount[];
  totals: LedgerTotalsMap;
  totalsBeforeYear: LedgerTotalsMap;
}): BalanceSheet {
  const { accounts, totals } = input;
  const assets = rowsOf(accounts, "ASSET", totals);
  const liabilities = rowsOf(accounts, "LIABILITY", totals);
  const equity = rowsOf(accounts, "EQUITY", totals);
  const profitToDate = profitCents(accounts, totals);
  const profitEarlier = profitCents(accounts, input.totalsBeforeYear);
  const profitThisYear = profitToDate - profitEarlier;
  const equityCents = equity.totalCents + profitToDate;
  const rightCents = liabilities.totalCents + equityCents;
  return {
    assets: { rows: assets.rows, total: fromCents(assets.totalCents) },
    liabilities: { rows: liabilities.rows, total: fromCents(liabilities.totalCents) },
    equity: {
      rows: equity.rows,
      profitOfEarlierYears: fromCents(profitEarlier),
      profitThisYear: fromCents(profitThisYear),
      total: fromCents(equityCents),
    },
    totals: { assets: fromCents(assets.totalCents), liabilitiesAndEquity: fromCents(rightCents) },
    difference: fromCents(assets.totalCents - rightCents),
    balanced: assets.totalCents === rightCents,
  };
}

// ---------------------------------------------------------- Profit & Loss

export type PnlRow = StatementRow & { previous: number | null };

export type ProfitAndLoss = {
  revenue: { rows: PnlRow[]; total: number; previous: number | null };
  costOfSales: { rows: PnlRow[]; total: number; previous: number | null };
  grossProfit: { amount: number; previous: number | null };
  expenses: { rows: PnlRow[]; total: number; previous: number | null };
  netProfit: { amount: number; previous: number | null };
  highlights: {
    serviceFees: number;
    ownerServiceCharges: number;
    utilityProfit: number;
    shopGrossProfit: number;
    stockLosses: number;
  };
};

const isCostOfSales = (a: StatementAccount) => a.systemKey === SYSTEM_ACCOUNT.COST_OF_SHOP_SALES;

function withPrevious(
  accounts: StatementAccount[],
  kind: LedgerAccountKind,
  current: LedgerTotalsMap,
  previous: LedgerTotalsMap | null,
  filter: (a: StatementAccount) => boolean,
) {
  const now = rowsOf(accounts, kind, current, filter);
  const prev = previous ? rowsOf(accounts, kind, previous, filter) : null;
  const ids = new Set([...now.rows, ...(prev?.rows ?? [])].map((r) => r.ledgerAccountId));
  const rows: PnlRow[] = accounts
    .filter((a) => ids.has(a.id))
    .sort(byCode)
    .map((a) => {
      const cur = now.rows.find((r) => r.ledgerAccountId === a.id);
      const old = prev?.rows.find((r) => r.ledgerAccountId === a.id);
      return {
        ledgerAccountId: a.id,
        name: a.name,
        code: a.code,
        systemKey: a.systemKey,
        amount: cur?.amount ?? 0,
        previous: prev ? old?.amount ?? 0 : null,
      };
    });
  return { rows, cents: now.totalCents, previousCents: prev ? prev.totalCents : null };
}

/**
 * Profit & Loss for a period from the books' period totals: revenue, cost of
 * Shop sales → gross profit, expenses → net profit. Deposits and Owner rent
 * never reach revenue (they post to liabilities). Optionally the previous
 * period's figures beside each line.
 */
export function buildProfitAndLoss(input: {
  accounts: StatementAccount[];
  totals: LedgerTotalsMap;
  previousTotals?: LedgerTotalsMap | null;
}): ProfitAndLoss {
  const { accounts, totals } = input;
  const prev = input.previousTotals ?? null;
  const revenue = withPrevious(accounts, "REVENUE", totals, prev, () => true);
  const cogs = withPrevious(accounts, "EXPENSE", totals, prev, isCostOfSales);
  const expenses = withPrevious(accounts, "EXPENSE", totals, prev, (a) => !isCostOfSales(a));
  const sub = (a: number | null, b: number | null) => (a === null || b === null ? null : fromCents(a - b));
  const gross = revenue.cents - cogs.cents;
  const grossPrev =
    revenue.previousCents === null || cogs.previousCents === null ? null : revenue.previousCents - cogs.previousCents;
  const keyCents = (key: string) => {
    const a = accounts.find((x) => x.systemKey === key);
    return a ? balanceCents(a.kind, totals, a.id) : 0;
  };
  return {
    revenue: { rows: revenue.rows, total: fromCents(revenue.cents), previous: revenue.previousCents === null ? null : fromCents(revenue.previousCents) },
    costOfSales: { rows: cogs.rows, total: fromCents(cogs.cents), previous: cogs.previousCents === null ? null : fromCents(cogs.previousCents) },
    grossProfit: { amount: fromCents(gross), previous: grossPrev === null ? null : fromCents(grossPrev) },
    expenses: { rows: expenses.rows, total: fromCents(expenses.cents), previous: expenses.previousCents === null ? null : fromCents(expenses.previousCents) },
    netProfit: { amount: fromCents(gross - expenses.cents), previous: sub(grossPrev, expenses.previousCents) },
    highlights: {
      serviceFees: fromCents(keyCents(SYSTEM_ACCOUNT.SERVICE_FEE_INCOME)),
      ownerServiceCharges: fromCents(keyCents(SYSTEM_ACCOUNT.OWNER_SERVICE_CHARGE_INCOME)),
      utilityProfit: fromCents(keyCents(SYSTEM_ACCOUNT.UTILITY_INCOME) - keyCents(SYSTEM_ACCOUNT.UTILITY_PURCHASES)),
      shopGrossProfit: fromCents(keyCents(SYSTEM_ACCOUNT.SHOP_SALES) - keyCents(SYSTEM_ACCOUNT.COST_OF_SHOP_SALES)),
      stockLosses: fromCents(keyCents(SYSTEM_ACCOUNT.STOCK_LOSSES)),
    },
  };
}

/**
 * The period just before [from, to] (business days "YYYY-MM-DD"): the same
 * number of whole months when the period is whole months, else the same
 * number of days.
 */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  const parse = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return { y, m, d };
  };
  const fmt = (dt: Date) => dt.toISOString().slice(0, 10);
  const f = parse(from);
  const t = parse(to);
  const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (f.d === 1 && t.d === lastDay(t.y, t.m)) {
    const months = (t.y - f.y) * 12 + (t.m - f.m) + 1;
    const pf = new Date(Date.UTC(f.y, f.m - 1 - months, 1));
    const pt = new Date(Date.UTC(f.y, f.m - 1, 0));
    return { from: fmt(pf), to: fmt(pt) };
  }
  const DAY = 86_400_000;
  const fromMs = Date.UTC(f.y, f.m - 1, f.d);
  const toMs = Date.UTC(t.y, t.m - 1, t.d);
  const days = Math.round((toMs - fromMs) / DAY) + 1;
  return { from: fmt(new Date(fromMs - days * DAY)), to: fmt(new Date(fromMs - DAY)) };
}

// --------------------------------------------------------------- Expenses

export type ExpenseLine = { ledgerAccountId: string; buildingId: string | null; debit: number; credit: number };

export type ExpensesBreakdown = {
  total: number;
  byCategory: {
    ledgerAccountId: string;
    name: string;
    code: string | null;
    categoryNames: string[];
    amount: number;
    share: number;
  }[];
  byBuilding: {
    buildingId: string | null;
    name: string;
    amount: number;
    share: number;
    categories: { ledgerAccountId: string; name: string; amount: number }[];
  }[];
};

/**
 * Expense lines grouped by expense Ledger Account (each Expense Category is
 * one, shown with the categories that post to it) and by Building (the
 * line's Building; none = Company-wide).
 */
export function buildExpensesBreakdown(input: {
  accounts: StatementAccount[];
  lines: ExpenseLine[];
  categoryNames?: Map<string, string[]>;
  buildingNames?: Map<string, string>;
}): ExpensesBreakdown {
  const accountById = new Map(input.accounts.filter((a) => a.kind === "EXPENSE").map((a) => [a.id, a]));
  const byAccount = new Map<string, number>();
  const byBuilding = new Map<string, Map<string, number>>();
  let totalCents = 0;
  for (const line of input.lines) {
    if (!accountById.has(line.ledgerAccountId)) continue;
    const cents = toCents(line.debit) - toCents(line.credit);
    if (cents === 0) continue;
    totalCents += cents;
    byAccount.set(line.ledgerAccountId, (byAccount.get(line.ledgerAccountId) ?? 0) + cents);
    const b = line.buildingId ?? "";
    const inner = byBuilding.get(b) ?? new Map<string, number>();
    inner.set(line.ledgerAccountId, (inner.get(line.ledgerAccountId) ?? 0) + cents);
    byBuilding.set(b, inner);
  }
  const share = (cents: number) => (totalCents === 0 ? 0 : Math.round((cents / totalCents) * 1000) / 10);
  const byCategory = [...byAccount.entries()]
    .filter(([, c]) => c !== 0)
    .map(([id, cents]) => {
      const a = accountById.get(id)!;
      return {
        ledgerAccountId: id,
        name: a.name,
        code: a.code,
        categoryNames: input.categoryNames?.get(id) ?? [],
        amount: fromCents(cents),
        share: share(cents),
      };
    })
    .sort((x, y) => y.amount - x.amount);
  const buildings = [...byBuilding.entries()]
    .map(([b, inner]) => {
      const cents = [...inner.values()].reduce((s, c) => s + c, 0);
      return {
        buildingId: b || null,
        name: b ? input.buildingNames?.get(b) ?? "Unknown Building" : "Company-wide (no Building)",
        amount: fromCents(cents),
        share: share(cents),
        categories: [...inner.entries()]
          .filter(([, c]) => c !== 0)
          .map(([id, c]) => ({ ledgerAccountId: id, name: accountById.get(id)!.name, amount: fromCents(c) }))
          .sort((x, y) => y.amount - x.amount),
      };
    })
    .filter((b) => toCents(b.amount) !== 0 || b.categories.length > 0)
    .sort((x, y) => {
      if (!x.buildingId !== !y.buildingId) return x.buildingId ? -1 : 1; // Company-wide last
      return y.amount - x.amount;
    });
  return { total: fromCents(totalCents), byCategory, byBuilding: buildings };
}

// ------------------------------------------------------------ Health check

/** One cent: books post per line in cents, subledgers per record, so a cent can differ. */
export const HEALTH_TOLERANCE = 0.01;

export type HealthInput = {
  key: string;
  label: string;
  /** What the subledger (records) says. */
  expected: number;
  /** What the Ledger Account says. */
  actual: number;
  ledgerAccountId?: string | null;
  href?: string | null;
};

export type HealthRow = HealthInput & { difference: number; ok: boolean };

/** Compare each subledger with its Ledger Account; flag a difference beyond one cent. */
export function compareHealth(
  checks: HealthInput[],
  tolerance = HEALTH_TOLERANCE,
): { rows: HealthRow[]; mismatches: number } {
  const tol = toCents(tolerance);
  const rows = checks.map((c) => {
    const diff = toCents(c.actual) - toCents(c.expected);
    return {
      ...c,
      expected: fromCents(toCents(c.expected)),
      actual: fromCents(toCents(c.actual)),
      difference: fromCents(diff),
      ok: Math.abs(diff) <= tol,
    };
  });
  return { rows, mismatches: rows.filter((r) => !r.ok).length };
}
