import type { Prisma } from "@prisma/client";
import { COMPANY_BOOK, getBooksSettings, getLedgerTotals } from "@/services/books/books.service";
import {
  ownerLedgerBalances,
  outstandingSalaryAdvances,
  shopAccountBalances,
  stockValuationAsOf,
  supplierUtilityBalances,
  unpaidBulkBillsTotal,
  unpaidInvoicesTotal,
  unpaidOwnerInvoicesTotal,
} from "@/services/books/books-subledgers.service";
import {
  buildBalanceSheet,
  buildExpensesBreakdown,
  buildProfitAndLoss,
  buildTrialBalance,
  compareHealth,
  HEALTH_TOLERANCE,
  type HealthInput,
  type LedgerTotalsMap,
  type StatementAccount,
} from "@/services/books/financial-statements";
import { accountBalance, toCents, type LedgerAccountKind } from "@/services/books/journal-rules";
import { pmSubledger } from "@/services/books/ports/subledger-port";
import { findActiveOpeningEntry } from "@/services/books/opening-catch-up.service";
import { getZonedParts, zonedTimeToUtc } from "@/utils/business-timezone";
import { companyTimeZone } from "@/areas/platform/company-time-zone";

/**
 * The accounting reports, all read from the books (admin only): Balance Sheet,
 * Profit & Loss, Expenses by category and Building, Account balances (Trial
 * Balance) and the books health check. Every function takes the Prisma client
 * so it runs on the test fake too.
 */

type Db = Prisma.TransactionClient;

/** Every Ledger Account, a Cash & Bank one named after its account. */
export async function loadStatementAccounts(db: Db, companyId: string): Promise<StatementAccount[]> {
  const accounts = await db.ledgerAccount.findMany({ where: { companyId, ...COMPANY_BOOK } });
  const cashIds = accounts.map((a) => a.cashAndBankAccountId).filter((x): x is string => !!x);
  const cash = cashIds.length ? await db.account.findMany({ where: { companyId, id: { in: cashIds } } }) : [];
  const cashName = new Map(cash.map((c) => [c.id, c.name]));
  return accounts.map((a) => ({
    id: a.id,
    name: (a.cashAndBankAccountId && cashName.get(a.cashAndBankAccountId)) || a.name,
    code: a.code,
    kind: a.kind as LedgerAccountKind,
    systemKey: a.systemKey,
    cashAndBankAccountId: a.cashAndBankAccountId,
  }));
}

async function booksMeta(db: Db, companyId: string) {
  // Brief 15 A: the Books Start Date shown is the stored date label (R10-G3(a)), as the settings show it.
  const booksStartDate = (await getBooksSettings(db, companyId))?.booksStartDate ?? null;
  const opening = booksStartDate ? await findActiveOpeningEntry(db, companyId) : null;
  return {
    booksStartDate,
    openingBalancesConfirmed: !!opening,
    openingEntryId: opening?.id ?? null,
  };
}

/** Midnight (business timezone) of 1 January of the date's year. */
function startOfBusinessYear(date: Date, tz: string): Date {
  const { year } = getZonedParts(date, tz);
  return zonedTimeToUtc(year, 1, 1, 0, 0, 0, 0, tz);
}

// ---------------------------------------------------------- Balance Sheet

export async function getBalanceSheetReport(db: Db, companyId: string, asOf: Date) {
  const yearStart = startOfBusinessYear(asOf, await companyTimeZone(db, companyId));
  const [meta, accounts, totals, totalsBeforeYear] = await Promise.all([
    booksMeta(db, companyId),
    loadStatementAccounts(db, companyId),
    getLedgerTotals(db, companyId, { asOf }),
    getLedgerTotals(db, companyId, { asOf: new Date(yearStart.getTime() - 1) }),
  ]);
  return {
    ...meta,
    asOf,
    yearStart,
    ...buildBalanceSheet({ accounts, totals, totalsBeforeYear }),
  };
}

// ---------------------------------------------------------- Profit & Loss

export async function getProfitAndLossReport(
  db: Db,
  companyId: string,
  input: { from: Date; to: Date; previous?: { from: Date; to: Date } | null },
) {
  const [meta, accounts, totals, previousTotals] = await Promise.all([
    booksMeta(db, companyId),
    loadStatementAccounts(db, companyId),
    getLedgerTotals(db, companyId, { from: input.from, asOf: input.to }),
    input.previous
      ? getLedgerTotals(db, companyId, { from: input.previous.from, asOf: input.previous.to })
      : Promise.resolve(null),
  ]);
  return {
    ...meta,
    period: { from: input.from, to: input.to },
    previousPeriod: input.previous ?? null,
    ...buildProfitAndLoss({ accounts, totals, previousTotals }),
  };
}

// --------------------------------------------------------------- Expenses

/**
 * Expenses for a period by Expense Category (expense Ledger Account) and by
 * Building, from the books' expense lines. Cancelled items are left out: an
 * entry that was reversed, and its Reversal, are both skipped.
 */
export async function getExpensesBreakdownReport(
  db: Db,
  companyId: string,
  input: { from: Date; to: Date; buildingId?: string | null },
) {
  const [meta, accounts] = await Promise.all([booksMeta(db, companyId), loadStatementAccounts(db, companyId)]);
  const expenseIds = accounts.filter((a) => a.kind === "EXPENSE").map((a) => a.id);
  const lines = expenseIds.length
    ? await db.journalLine.findMany({
        where: {
          companyId,
          ledgerAccountId: { in: expenseIds },
          date: { gte: input.from, lte: input.to },
          ...(input.buildingId ? { buildingId: input.buildingId } : {}),
        },
        select: { journalEntryId: true, ledgerAccountId: true, buildingId: true, debit: true, credit: true },
      })
    : [];
  const entryIds = [...new Set(lines.map((l) => l.journalEntryId))];
  const entries = entryIds.length
    ? await db.journalEntry.findMany({
        where: { id: { in: entryIds } },
        select: { id: true, reversedAt: true, reversalOfId: true, sourceType: true },
      })
    : [];
  const cancelled = new Set(entries.filter((e) => e.reversedAt || e.reversalOfId).map((e) => e.id));
  const kept = lines.filter((l) => !cancelled.has(l.journalEntryId));

  const [categories, buildings] = await Promise.all([
    // R9-27 (a): this file is books code, so pm reads its own Expense Categories and hands the names over.
    pmSubledger().expenseCategoryNames(db, companyId),
    db.building.findMany({ where: { companyId }, select: { id: true, name: true } }),
  ]);
  const categoryNames = new Map<string, string[]>();
  for (const c of categories) {
    if (!c.ledgerAccountId) continue;
    categoryNames.set(c.ledgerAccountId, [...(categoryNames.get(c.ledgerAccountId) ?? []), c.name].sort());
  }
  return {
    ...meta,
    period: { from: input.from, to: input.to },
    buildingId: input.buildingId ?? null,
    buildings: buildings.map((b) => ({ id: b.id, name: b.name })).sort((a, b) => a.name.localeCompare(b.name)),
    ...buildExpensesBreakdown({
      accounts,
      lines: kept.map((l) => ({
        ledgerAccountId: l.ledgerAccountId,
        buildingId: l.buildingId ?? null,
        debit: l.debit,
        credit: l.credit,
      })),
      categoryNames,
      buildingNames: new Map(buildings.map((b) => [b.id, b.name])),
    }),
  };
}

// ---------------------------------------------- Account balances + health

export async function getTrialBalanceReport(db: Db, companyId: string, asOf: Date) {
  const [meta, accounts, totals] = await Promise.all([
    booksMeta(db, companyId),
    loadStatementAccounts(db, companyId),
    getLedgerTotals(db, companyId, { asOf }),
  ]);
  return { ...meta, asOf, ...buildTrialBalance(accounts, totals) };
}

const balanceOf = (accounts: StatementAccount[], totals: LedgerTotalsMap, systemKey: string) => {
  const a = accounts.find((x) => x.systemKey === systemKey);
  return {
    id: a?.id ?? null,
    balance: a ? accountBalance(a.kind, totals.get(a.id) ?? { debit: 0, credit: 0 }) : 0,
  };
};

const sumMap = (m: Map<string, number>) => [...m.values()].reduce((s, v) => s + toCents(v), 0) / 100;

/**
 * Today's books against the records they summarise: each Cash & Bank Account
 * against its Ledger Account, Σ Owner Ledger against Owner Funds Payable, the
 * Stock valuation against the Stock accounts, unpaid Bulk Utility Bills
 * against Owed to Suppliers, Shop Account balances against Shop
 * Receivable, unpaid Invoices against Tenant Receivable, unpaid Owner Invoices
 * against Owner Receivable, and outstanding Salary Advances. A difference
 * beyond one cent is flagged.
 */
export async function getBooksHealthCheck(db: Db, companyId: string, now = new Date()) {
  const [meta, accounts, totals] = await Promise.all([
    booksMeta(db, companyId),
    loadStatementAccounts(db, companyId),
    getLedgerTotals(db, companyId),
  ]);
  const checks: HealthInput[] = [];

  const cashAccounts = await db.account.findMany({ where: { companyId, isDeleted: false, ...COMPANY_BOOK }, orderBy: { name: "asc" } });
  for (const cash of cashAccounts) {
    const ledger = accounts.find((a) => a.cashAndBankAccountId === cash.id);
    checks.push({
      key: `cash:${cash.id}`,
      label: `Cash & Bank: ${cash.name}`,
      expected: cash.balance,
      actual: ledger ? accountBalance("ASSET", totals.get(ledger.id) ?? { debit: 0, credit: 0 }) : 0,
      ledgerAccountId: ledger?.id ?? null,
      href: "/dashboard/admin/financial/accounts",
    });
  }

  const ofp = balanceOf(accounts, totals, "OWNER_FUNDS_PAYABLE");
  checks.push({
    key: "OWNER_FUNDS_PAYABLE",
    label: "Owner Ledger balances vs Owner Funds Payable",
    expected: sumMap(await ownerLedgerBalances(db, companyId)),
    actual: ofp.balance,
    ledgerAccountId: ofp.id,
    href: "/dashboard/admin/owners",
  });

  const valuation = await stockValuationAsOf(db, companyId, now);
  for (const [key, kind, label] of [
    ["STOCK_SUPPLIES", "SUPPLY", "Stock valuation (Supplies) vs Stock – Supplies"],
    ["STOCK_SHOP", "SHOP_PRODUCT", "Stock valuation (Shop) vs Stock – Shop"],
  ] as const) {
    const b = balanceOf(accounts, totals, key);
    checks.push({
      key,
      label,
      expected: valuation.totals.byKind[kind],
      actual: b.balance,
      ledgerAccountId: b.id,
      href: "/dashboard/admin/reports/stock-valuation",
    });
  }

  const supplierUtility = [...(await supplierUtilityBalances(db, companyId)).values()];
  const sumOf = (k: "uncollected" | "collected" | "paidOut") =>
    supplierUtility.reduce((s, r) => s + Math.round(r[k] * 100), 0) / 100;
  const owed = balanceOf(accounts, totals, "OWED_TO_UTILITY_PROVIDERS");
  checks.push({
    key: "OWED_TO_UTILITY_PROVIDERS",
    label: "Unpaid Supplier bills + utility share collected − payouts vs Owed to Suppliers",
    expected: Math.round(((await unpaidBulkBillsTotal(db, companyId)) + sumOf("collected") - sumOf("paidOut")) * 100) / 100,
    actual: owed.balance,
    ledgerAccountId: owed.id,
    href: "/dashboard/admin/suppliers",
  });
  const usu = balanceOf(accounts, totals, "UNCOLLECTED_SUPPLIER_UTILITY");
  checks.push({
    key: "UNCOLLECTED_SUPPLIER_UTILITY",
    label: "Suppliers' share on unpaid Invoices vs Uncollected Supplier Utility",
    expected: sumOf("uncollected"),
    actual: usu.balance,
    ledgerAccountId: usu.id,
    href: "/dashboard/admin/suppliers",
  });

  const shop = balanceOf(accounts, totals, "SHOP_RECEIVABLE");
  checks.push({
    key: "SHOP_RECEIVABLE",
    label: "Shop Account balances vs Shop Receivable",
    expected: sumMap(await shopAccountBalances(db, companyId)),
    actual: shop.balance,
    ledgerAccountId: shop.id,
    href: "/dashboard/admin/pos",
  });

  const rr = balanceOf(accounts, totals, "RENT_RECEIVABLE");
  checks.push({
    key: "RENT_RECEIVABLE",
    label: "Unpaid Invoices vs Tenant Receivable",
    expected: await unpaidInvoicesTotal(db, companyId),
    actual: rr.balance,
    ledgerAccountId: rr.id,
    href: "/dashboard/admin/financial/invoices",
  });

  const or = balanceOf(accounts, totals, "OWNER_RECEIVABLE");
  checks.push({
    key: "OWNER_RECEIVABLE",
    label: "Unpaid Owner Invoices vs Owner Receivable",
    expected: await unpaidOwnerInvoicesTotal(db, companyId),
    actual: or.balance,
    ledgerAccountId: or.id,
    href: "/dashboard/admin/financial/owner-invoices",
  });

  const advances = balanceOf(accounts, totals, "SALARY_ADVANCES");
  checks.push({
    key: "SALARY_ADVANCES",
    label: "Outstanding salary advances vs Salary Advances",
    expected:
      (await outstandingSalaryAdvances(db, companyId)).reduce((s, a) => s + toCents(a.remainingBalance), 0) / 100,
    actual: advances.balance,
    ledgerAccountId: advances.id,
    href: "/dashboard/admin/hrm/advances",
  });

  return { ...meta, checkedAt: now, tolerance: HEALTH_TOLERANCE, ...compareHealth(checks) };
}
