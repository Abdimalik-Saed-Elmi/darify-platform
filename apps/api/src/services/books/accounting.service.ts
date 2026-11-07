import { randomUUID } from "crypto";
import type { JournalEntry, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  postCashAndBank,
  withCashAndBankTransaction,
} from "@/services/financial/cash-and-bank-posting.service";
import {
  CASH_AND_BANK_REFERENCE,
  reverseEntries,
} from "@/services/financial/cash-and-bank-rules";
import {
  CHART_GROUPS,
  connectedToLabel,
  ledgerAccountUniqueKey,
  nextAccountCode,
  planLedgerAccountInput,
  planLedgerAccountName,
} from "./chart-of-accounts";
import {
  accountBalance,
  JournalRuleError,
  planBooksStartDate,
  roundMoney,
  runningBalances,
  type LedgerAccountKind,
} from "./journal-rules";
import {
  ensureBooksSettings,
  getBooksStartDate,
  ensureChartOfAccounts,
  COMPANY_BOOK,
  getLedgerTotals,
  postJournalEntry,
  reverseJournalEntryById,
} from "./books.service";
import { isBooksCatchUpRunning, previewBooksCatchUp, runBooksCatchUp, startBackgroundCatchUp } from "./books-catch-up.service";

/** Post for about this long per request (under proxy timeouts); the page asks again for the rest. */
const CATCH_UP_BUDGET_MS = 20_000;
import { changeBooksStartDate, previewStartDateChange } from "./books-start-change.service";
import { UTILITY_SUPPLIER_VERSION } from "./supplier-utility-repost.service";
import { accountOpeningEligibility, getAccountOpening, setAccountOpening } from "./account-opening.service";
// ----- brief 9 SW -----
import { journalEntryVisible, ledgerAccountVisible } from "./book-access";
// ----- end brief 9 SW -----

/** Set an account's opening balance (admin): posted on the System Start Date against Opening Balances. */
export async function setLedgerAccountOpening(companyId: string, ledgerAccountId: string, input: { amount?: unknown }, createdById?: string | null) {
  // ----- brief 9 SW ----- a Module's Book is written only while the Company may write that Module
  if (!(await ledgerAccountVisible(companyId, ledgerAccountId, "write"))) throw new JournalRuleError("Ledger Account not found");
  // ----- end brief 9 SW -----
  return withCashAndBankTransaction((tx) => setAccountOpening(tx, companyId, ledgerAccountId, input, { createdById }));
}
import {
  JOURNAL_SOURCE,
  planManualJournal,
  planManualJournalCashEntries,
} from "./posting-plans";

/**
 * What the accounting pages read and the admin actions on the books: the Chart
 * of Accounts with balances, account history, Manual Journals, and the Books
 * Start Date. Admin only (mounted under /admin/accounting).
 */

type Db = Prisma.TransactionClient;
const db = () => prisma as unknown as Db;

// ------------------------------------------------------------ settings

/**
 * The first day the Company recorded money or stock: the earliest Invoice,
 * Payment, Expense, bill, Shop sale, Stock In, Owner money or Cash & Bank
 * movement. Starting the books on it brings nothing forward — every record
 * posts on its own date.
 */
export async function getFirstActivity(companyId: string): Promise<{ date: Date; what: string } | null> {
  const first = <T extends { [k: string]: unknown }>(rows: T[], field: keyof T, what: string) =>
    rows[0] && rows[0][field] instanceof Date ? { date: rows[0][field] as Date, what } : null;
  const asc = (field: string) => ({ orderBy: { [field]: "asc" as const }, take: 1 });
  const candidates = await Promise.all([
    prisma.invoice.findMany({ where: { companyId, isDeleted: false }, select: { invoiceDate: true }, ...asc("invoiceDate") }).then((r) => first(r, "invoiceDate", "first Invoice")),
    prisma.financialPayment.findMany({ where: { companyId, isDeleted: false }, select: { paidAt: true }, ...asc("paidAt") }).then((r) => first(r, "paidAt", "first Payment")),
    prisma.expense.findMany({ where: { companyId }, select: { expenseDate: true, createdAt: true }, ...asc("createdAt") }).then((r) =>
      r[0] ? { date: r[0].expenseDate ?? r[0].createdAt, what: "first Expense" } : null,
    ),
    prisma.bulkUtilityBill.findMany({ where: { companyId }, select: { billDate: true }, ...asc("billDate") }).then((r) => first(r, "billDate", "first Bulk Utility Bill")),
    prisma.supplierBill.findMany({ where: { companyId }, select: { billDate: true }, ...asc("billDate") }).then((r) => first(r, "billDate", "first Supplier Bill")),
    prisma.posSale.findMany({ where: { companyId }, select: { soldAt: true }, ...asc("soldAt") }).then((r) => first(r, "soldAt", "first Shop sale")),
    prisma.stockBatch.findMany({ where: { companyId }, select: { receivedAt: true }, ...asc("receivedAt") }).then((r) => first(r, "receivedAt", "first Stock In")),
    prisma.ownerLedgerTransaction.findMany({ where: { companyId }, select: { createdAt: true }, ...asc("createdAt") }).then((r) => first(r, "createdAt", "first Owner Ledger entry")),
    prisma.accountTransaction.findMany({ where: { companyId }, select: { createdAt: true }, ...asc("createdAt") }).then((r) => first(r, "createdAt", "first Cash & Bank movement")),
  ]);
  const found = candidates.filter((c): c is { date: Date; what: string } => !!c);
  if (!found.length) return null;
  // Expenses: the earliest by createdAt may not be the earliest spent; good enough as a hint.
  return found.reduce((a, b) => (b.date.getTime() < a.date.getTime() ? b : a));
}

export async function getBooksSettingsView(companyId: string) {
  const settings = await ensureBooksSettings(db(), companyId);
  const entryCount = await prisma.journalEntry.count({ where: { companyId, ...COMPANY_BOOK } });
  const catchUp = await previewBooksCatchUp(db(), companyId);
  // Waiting records are brought into the books by the system, not by a button.
  const repostDue = !!settings.booksStartDate && (settings.utilitySupplierVersion ?? 0) < UTILITY_SUPPLIER_VERSION;
  const syncing =
    catchUp.total > 0 || repostDue || isBooksCatchUpRunning(companyId) ? startBackgroundCatchUp(companyId, db()) : false;
  return {
    syncing,
    booksStartDate: settings.booksStartDate,
    locked: entryCount > 0,
    entryCount,
    /** The first day anything was recorded — the suggested start date. */
    firstActivity: await getFirstActivity(companyId),
    /** Records since the start that are still waiting for their Journal Entry. */
    catchUp,
  };
}

/**
 * Set the Books Start Date (admin). Seeds the chart first; locked once anything
 * has posted. Records already saved on or after the date are then posted
 * (catch-up), so the books start complete.
 */
export async function setBooksStartDate(companyId: string, date: unknown, createdById?: string | null) {
  await ensureChartOfAccounts(db(), companyId);
  await withCashAndBankTransaction(async (tx) => {
    const settings = await ensureBooksSettings(tx, companyId);
    const entryCount = await tx.journalEntry.count({ where: { companyId, ...COMPANY_BOOK } });
    const booksStartDate = planBooksStartDate({
      date: typeof date === "string" ? date : "",
      now: new Date(),
      hasEntries: entryCount > 0,
    });
    await tx.booksSettings.update({ where: { id: settings.id }, data: { booksStartDate } });
  });
  const posted = await runBooksCatchUp(companyId, { db: db(), createdById, maxMs: CATCH_UP_BUDGET_MS });
  return { ...(await getBooksSettingsView(companyId)), posted };
}

/**
 * Before a date is saved: how many records it would leave before the start
 * (summed into Opening Balances) and how many it would post one by one.
 */
export async function previewSystemStart(companyId: string, date: unknown) {
  const start = planBooksStartDate({ date: typeof date === "string" ? date : "", now: new Date(), hasEntries: false });
  const [after, invoicesBefore, paymentsBefore] = await Promise.all([
    previewBooksCatchUp(db(), companyId, start),
    prisma.invoice.count({ where: { companyId, isDeleted: false, status: { not: "CANCELLED" }, invoiceDate: { lt: start } } }),
    prisma.financialPayment.count({ where: { companyId, isDeleted: false, paidAt: { lt: start } } }),
  ]);
  return { booksStartDate: start, after, before: { invoices: invoicesBefore, payments: paymentsBefore } };
}

/** What changing a started System Start Date to `date` would do (read-only). */
export async function previewSystemStartChange(companyId: string, date: unknown) {
  const [change, records] = await Promise.all([
    previewStartDateChange(db(), companyId, date),
    previewSystemStart(companyId, date),
  ]);
  return { ...change, after: records.after, before: records.before };
}

/** Change a started System Start Date (admin, with a reason); see books-start-change.service. */
export async function changeSystemStartDate(companyId: string, input: { date?: unknown; reason?: unknown }, createdById?: string | null) {
  const out = await changeBooksStartDate(companyId, input, { db: db(), createdById, maxMs: CATCH_UP_BUDGET_MS });
  return { ...(await getBooksSettingsView(companyId)), posted: out.posted, reversed: out.reversed };
}

/** Post the records still waiting since the Books Start Date (admin, on demand). */
export async function catchUpBooks(companyId: string, createdById?: string | null) {
  const posted = await runBooksCatchUp(companyId, { db: db(), createdById, maxMs: CATCH_UP_BUDGET_MS });
  return { ...(await getBooksSettingsView(companyId)), posted };
}

// ------------------------------------------------------- chart of accounts

export type ChartAccountRow = {
  id: string;
  name: string;
  code: string | null;
  kind: LedgerAccountKind;
  systemKey: string | null;
  isBuiltIn: boolean;
  isActive: boolean;
  connectedTo: string;
  cashAndBankAccountId: string | null;
  expenseCategories: string[];
  debit: number;
  credit: number;
  balance: number;
  canRename: boolean;
  canDeactivate: boolean;
};

const sortCode = (a: { code: string | null; cashAndBankAccountId: string | null; name: string }) =>
  a.cashAndBankAccountId ? `0000 ${a.name}` : `${a.code ?? "9999"} ${a.name}`;

export async function getChartOfAccounts(companyId: string) {
  await ensureChartOfAccounts(db(), companyId);
  // Bring anything waiting into the books in the background (at most every 5 minutes from here).
  if (await getBooksStartDate(db(), companyId)) startBackgroundCatchUp(companyId, db(), { minIntervalMs: 5 * 60_000 });
  const [settings, accounts, cashAccounts, categories, totals] = await Promise.all([
    prisma.booksSettings.findFirst({ where: { companyId } }),
    prisma.ledgerAccount.findMany({ where: { companyId, ...COMPANY_BOOK } }),
    prisma.account.findMany({
      where: { companyId },
      select: { id: true, name: true, isDeleted: true, isActive: true },
    }),
    prisma.expenseCategory.findMany({
      where: { companyId, isDeleted: false },
      select: { name: true, ledgerAccountId: true },
    }),
    getLedgerTotals(db(), companyId),
  ]);
  const cashById = new Map(cashAccounts.map((a) => [a.id, a]));
  const categoriesBy = new Map<string, string[]>();
  for (const c of categories) {
    if (!c.ledgerAccountId) continue;
    categoriesBy.set(c.ledgerAccountId, [...(categoriesBy.get(c.ledgerAccountId) ?? []), c.name]);
  }

  const rows: ChartAccountRow[] = [];
  for (const a of accounts) {
    const t = totals.get(a.id) ?? { debit: 0, credit: 0 };
    const cash = a.cashAndBankAccountId ? cashById.get(a.cashAndBankAccountId) : undefined;
    const hasActivity = t.debit !== 0 || t.credit !== 0;
    if (a.cashAndBankAccountId && (!cash || cash.isDeleted) && !hasActivity) continue;
    const kind = a.kind as LedgerAccountKind;
    rows.push({
      id: a.id,
      name: cash ? `${cash.name}${cash.isDeleted ? " (deleted)" : ""}` : a.name,
      code: a.code,
      kind,
      systemKey: a.systemKey,
      isBuiltIn: a.isBuiltIn,
      isActive: cash ? !cash.isDeleted && cash.isActive : a.isActive,
      connectedTo: connectedToLabel(
        { kind, systemKey: a.systemKey, cashAndBankAccountId: a.cashAndBankAccountId },
        { cashAndBankName: cash?.name },
      ),
      cashAndBankAccountId: a.cashAndBankAccountId,
      expenseCategories: (categoriesBy.get(a.id) ?? []).sort(),
      debit: t.debit,
      credit: t.credit,
      balance: accountBalance(kind, t),
      canRename: !a.cashAndBankAccountId,
      canDeactivate: !a.isBuiltIn,
    });
  }

  return {
    booksStartDate: settings?.booksStartDate ?? null,
    groups: CHART_GROUPS.map((g) => {
      const accountsOfKind = rows
        .filter((r) => r.kind === g.kind)
        .sort((x, y) => sortCode(x).localeCompare(sortCode(y)));
      return {
        kind: g.kind,
        label: g.label,
        total: Math.round(accountsOfKind.reduce((s, r) => s + r.balance, 0) * 100) / 100,
        accounts: accountsOfKind,
      };
    }),
  };
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Add a Ledger Account (admin). The kind decides its connection: an expense one
 * is also created as an Expense Category, a revenue one is offered as an
 * income type, any other is used only by Manual Journals.
 */
export async function createLedgerAccount(companyId: string, input: { name?: unknown; kind?: unknown }) {
  const { name, kind } = planLedgerAccountInput(input);
  await ensureChartOfAccounts(db(), companyId);
  return withCashAndBankTransaction(async (tx) => {
    const existing = await tx.ledgerAccount.findMany({
      where: { companyId, ...COMPANY_BOOK },
      select: { name: true, code: true, kind: true, cashAndBankAccountId: true },
    });
    if (existing.some((a) => !a.cashAndBankAccountId && sameName(a.name, name))) {
      throw new JournalRuleError(`There is already a Ledger Account called “${name}”`);
    }
    const account = await tx.ledgerAccount.create({
      data: {
        companyId,
        kind,
        name,
        code: nextAccountCode(
          kind,
          existing.filter((a) => a.kind === kind).map((a) => a.code),
        ),
        systemKey: null,
        cashAndBankAccountId: null,
        isBuiltIn: false,
        isActive: true,
        uniqueKey: ledgerAccountUniqueKey(companyId, { customId: randomUUID() }),
      },
    });
    if (kind === "EXPENSE") {
      const category = await tx.expenseCategory.findFirst({ where: { companyId, name } });
      if (category && category.ledgerAccountId) {
        throw new JournalRuleError(`There is already an Expense Category called “${name}”`);
      }
      if (category) {
        await tx.expenseCategory.update({
          where: { id: category.id },
          data: { ledgerAccountId: account.id, isActive: true, isDeleted: false },
        });
      } else {
        await tx.expenseCategory.create({
          data: { companyId, name, ledgerAccountId: account.id, isActive: true, isDeleted: false },
        });
      }
    }
    return account;
  });
}

/** Rename any Ledger Account but a Cash & Bank one; (de)activate Company-added ones. */
export async function updateLedgerAccount(
  companyId: string,
  id: string,
  input: { name?: unknown; isActive?: unknown },
) {
  return withCashAndBankTransaction(async (tx) => {
    const account = await tx.ledgerAccount.findFirst({ where: { id, companyId } });
    if (!account) throw new JournalRuleError("Ledger Account not found");
    // ----- brief 9 SW -----
    if (!(await ledgerAccountVisible(companyId, id, "write"))) throw new JournalRuleError("Ledger Account not found");
    // ----- end brief 9 SW -----
    const data: Prisma.LedgerAccountUpdateInput = {};
    if (input.name !== undefined) {
      if (account.cashAndBankAccountId) {
        throw new JournalRuleError("Rename the Cash & Bank Account itself; its Ledger Account follows");
      }
      const name = planLedgerAccountName(input.name);
      const clash = await tx.ledgerAccount.findMany({
        where: { companyId, id: { not: id } },
        select: { name: true, cashAndBankAccountId: true },
      });
      if (clash.some((a) => !a.cashAndBankAccountId && sameName(a.name, name))) {
        throw new JournalRuleError(`There is already a Ledger Account called “${name}”`);
      }
      data.name = name;
    }
    if (input.isActive !== undefined) {
      const isActive = input.isActive === true || input.isActive === "true";
      if (account.isBuiltIn && !isActive) {
        throw new JournalRuleError("Built-in Ledger Accounts cannot be deactivated");
      }
      data.isActive = isActive;
      if (account.kind === "EXPENSE") {
        await tx.expenseCategory.updateMany({
          where: { companyId, ledgerAccountId: account.id, isDeleted: false },
          data: { isActive },
        });
      }
    }
    return tx.ledgerAccount.update({ where: { id: account.id }, data });
  });
}

/** Ledger Accounts a Manual Journal may use (active), for the account picker. */
export async function listPostableLedgerAccounts(companyId: string) {
  const chart = await getChartOfAccounts(companyId);
  return chart.groups.flatMap((g) =>
    g.accounts
      .filter((a) => a.isActive)
      .map((a) => ({
        id: a.id,
        name: a.name,
        code: a.code,
        kind: a.kind,
        cashAndBankAccountId: a.cashAndBankAccountId,
        balance: a.balance,
      })),
  );
}

// ---------------------------------------------------------------- history

const HISTORY_LIMIT = 2000;

/** Where a Journal Entry's source record lives, for the "View" link. */
/**
 * Who and where each line is about, in words: the Tenant (from its Invoice or
 * Payment), the Unit and Building, and the Owner or Supplier it belongs to —
 * instead of bare ids. Looked up in batches.
 */
async function lineContexts(
  lines: { id: string; journalEntryId: string; unitId: string | null; buildingId: string | null; ownerId: string | null; supplierId: string | null }[],
  entryById: Map<string, Pick<JournalEntry, "sourceType" | "sourceId">>,
): Promise<Map<string, { tenant: string | null; unit: string | null; party: string | null }>> {
  const ids = (pick: (l: (typeof lines)[number]) => string | null) => [...new Set(lines.map(pick).filter((x): x is string => !!x))];
  const sourceIds = (type: string) =>
    [...new Set(lines.map((l) => entryById.get(l.journalEntryId)).filter((e) => e?.sourceType === type && e.sourceId).map((e) => e!.sourceId!))];
  const invoiceIds = sourceIds(JOURNAL_SOURCE.INVOICE);
  const paymentIds = sourceIds(JOURNAL_SOURCE.PAYMENT);
  const [invoices, payments, units, buildings, owners, suppliers] = await Promise.all([
    invoiceIds.length ? prisma.invoice.findMany({ where: { id: { in: invoiceIds } }, select: { id: true, tenantId: true, unitId: true } }) : [],
    paymentIds.length ? prisma.financialPayment.findMany({ where: { id: { in: paymentIds } }, select: { id: true, tenantId: true, unitId: true } }) : [],
    prisma.unit.findMany({ where: { id: { in: ids((l) => l.unitId) } }, select: { id: true, unitNumber: true, buildingId: true } }),
    prisma.building.findMany({ where: { id: { in: ids((l) => l.buildingId) } }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { id: { in: ids((l) => l.ownerId) } }, select: { id: true, name: true } }),
    prisma.supplier.findMany({ where: { id: { in: ids((l) => l.supplierId) } }, select: { id: true, name: true } }),
  ]);
  const tenantIds = [...new Set([...invoices, ...payments].map((x) => x.tenantId))];
  const tenants = tenantIds.length
    ? await prisma.tenant.findMany({
        where: { id: { in: tenantIds } },
        select: { id: true, displayName: true, contactPhone: true, user: { select: { name: true } } },
      })
    : [];
  // The same name the Tenant pages show: the portal user's name, else the display name.
  const tenantName = new Map(
    tenants.map((t) => [t.id, t.user?.name?.trim() || t.displayName?.trim() || t.contactPhone || "Unnamed tenant"]),
  );
  const tenantOfSource = new Map<string, string>([
    ...invoices.map((i) => [`INVOICE:${i.id}`, i.tenantId] as [string, string]),
    ...payments.map((p) => [`PAYMENT:${p.id}`, p.tenantId] as [string, string]),
  ]);
  const unitById = new Map(units.map((u) => [u.id, u]));
  const buildingName = new Map(buildings.map((b) => [b.id, b.name]));
  const ownerName = new Map(owners.map((o) => [o.id, o.name ?? "Owner"]));
  const supplierName = new Map(suppliers.map((s) => [s.id, s.name]));

  const out = new Map<string, { tenant: string | null; unit: string | null; party: string | null }>();
  for (const l of lines) {
    const e = entryById.get(l.journalEntryId);
    const tenantId = e?.sourceId ? tenantOfSource.get(`${e.sourceType}:${e.sourceId}`) : undefined;
    const unit = l.unitId ? unitById.get(l.unitId) : undefined;
    const building = l.buildingId ? buildingName.get(l.buildingId) : unit ? buildingName.get(unit.buildingId!) : undefined;
    out.set(l.id, {
      tenant: tenantId ? tenantName.get(tenantId) ?? null : null,
      // Unit numbers are often stored as "UNIT 202" already: add the word only when missing.
      unit: unit
        ? `${/^unit\b/i.test(unit.unitNumber.trim()) ? unit.unitNumber.trim() : `Unit ${unit.unitNumber}`}${building ? ` · ${building}` : ""}`
        : building ?? null,
      party: l.ownerId ? `Owner: ${ownerName.get(l.ownerId) ?? "—"}` : l.supplierId ? `Supplier: ${supplierName.get(l.supplierId) ?? "—"}` : null,
    });
  }
  return out;
}

async function sourceLinks(entries: Pick<JournalEntry, "id" | "sourceType" | "sourceId">[]) {
  const lineIds = entries
    .filter((e) => (e.sourceType === JOURNAL_SOURCE.PAYROLL_LINE || e.sourceType === JOURNAL_SOURCE.ADVANCE_RECOVERY) && e.sourceId)
    .map((e) => e.sourceId!);
  const payrollLines = lineIds.length
    ? await prisma.payrollLine.findMany({ where: { id: { in: lineIds } }, select: { id: true, payrollId: true } })
    : [];
  const payrollOf = new Map(payrollLines.map((l) => [l.id, l.payrollId]));
  // Owner Payout / Top-up link to the Owner; an Owner Invoice Payment to its Owner Invoice.
  const idsOf = (...types: string[]) =>
    entries.filter((e) => types.includes(e.sourceType) && e.sourceId).map((e) => e.sourceId!);
  const ownerMoneyIds = idsOf(JOURNAL_SOURCE.OWNER_PAYOUT, JOURNAL_SOURCE.OWNER_TOP_UP);
  const ownerInvoicePaymentIds = idsOf(JOURNAL_SOURCE.OWNER_INVOICE_PAYMENT);
  const bulkBillPaymentIds = idsOf(JOURNAL_SOURCE.BULK_UTILITY_BILL_PAYMENT);
  // Stock events link to their item (Supply or Shop Product); a Shop Account payment to its Tenant.
  const batchIds = idsOf(JOURNAL_SOURCE.STOCK_IN, JOURNAL_SOURCE.STOCK_OPENING);
  const usageIds = idsOf(JOURNAL_SOURCE.SUPPLY_USAGE);
  const adjustmentIds = idsOf(JOURNAL_SOURCE.STOCK_ADJUSTMENT);
  const shopPaymentIds = idsOf(JOURNAL_SOURCE.SHOP_ACCOUNT_PAYMENT);
  const [batches, usages, adjustments, shopPayments] = await Promise.all([
    batchIds.length
      ? prisma.stockBatch.findMany({ where: { id: { in: batchIds } }, select: { id: true, itemId: true, itemKind: true } })
      : [],
    usageIds.length
      ? prisma.inventoryUsage.findMany({ where: { id: { in: usageIds } }, select: { id: true, itemId: true } })
      : [],
    adjustmentIds.length
      ? prisma.stockAdjustment.findMany({ where: { id: { in: adjustmentIds } }, select: { id: true, itemId: true, itemKind: true } })
      : [],
    shopPaymentIds.length
      ? prisma.posTenantPayment.findMany({ where: { id: { in: shopPaymentIds } }, select: { id: true, tenantId: true } })
      : [],
  ]);
  const kindOf = new Map<string, string>([
    ...batches.map((b) => [b.id, b.itemKind] as [string, string]),
    ...usages.map((u) => [u.id, "SUPPLY"] as [string, string]),
    ...adjustments.map((a) => [a.id, a.itemKind] as [string, string]),
  ]);
  const [ownerMoney, ownerInvoicePayments, bulkBillPayments] = await Promise.all([
    ownerMoneyIds.length
      ? prisma.ownerLedgerTransaction.findMany({ where: { id: { in: ownerMoneyIds } }, select: { id: true, ownerId: true } })
      : [],
    ownerInvoicePaymentIds.length
      ? prisma.ownerInvoicePayment.findMany({
          where: { id: { in: ownerInvoicePaymentIds } },
          select: { id: true, ownerInvoiceId: true },
        })
      : [],
    bulkBillPaymentIds.length
      ? prisma.bulkUtilityBillPayment.findMany({
          where: { id: { in: bulkBillPaymentIds } },
          select: { id: true, bulkUtilityBillId: true },
        })
      : [],
  ]);
  const parentOf = new Map<string, string>([
    ...payrollOf,
    ...ownerMoney.map((t) => [t.id, t.ownerId] as [string, string]),
    ...ownerInvoicePayments.map((p) => [p.id, p.ownerInvoiceId] as [string, string]),
    ...bulkBillPayments.map((p) => [p.id, p.bulkUtilityBillId] as [string, string]),
    ...batches.map((b) => [b.id, b.itemId] as [string, string]),
    ...usages.map((u) => [u.id, u.itemId] as [string, string]),
    ...adjustments.map((a) => [a.id, a.itemId] as [string, string]),
    ...shopPayments.map((p) => [p.id, p.tenantId] as [string, string]),
  ]);
  return (
    e: Pick<JournalEntry, "sourceType" | "sourceId">,
  ): { type: string; id: string; parentId?: string; itemKind?: string } | null => {
    if (!e.sourceId) return null;
    const parentId = parentOf.get(e.sourceId);
    const itemKind = kindOf.get(e.sourceId);
    return { type: e.sourceType, id: e.sourceId, ...(parentId ? { parentId } : {}), ...(itemKind ? { itemKind } : {}) };
  };
}

/**
 * Every line on one Ledger Account with a running balance (normal side
 * positive), oldest first, optionally within [from, to]; lines before `from`
 * make the opening balance.
 */
export async function getLedgerAccountHistory(
  companyId: string,
  id: string,
  options: { from?: Date; to?: Date } = {},
) {
  // ----- brief 9 SW ----- a Module's Book shows only while the Company may read that Module
  if (!(await ledgerAccountVisible(companyId, id, "read"))) throw new JournalRuleError("Ledger Account not found");
  // ----- end brief 9 SW -----
  const account = await prisma.ledgerAccount.findFirst({ where: { id, companyId } });
  if (!account) throw new JournalRuleError("Ledger Account not found");
  const kind = account.kind as LedgerAccountKind;
  const cash = account.cashAndBankAccountId
    ? await prisma.account.findFirst({ where: { id: account.cashAndBankAccountId }, select: { name: true } })
    : null;

  let opening = 0;
  if (options.from) {
    const before = await prisma.journalLine.aggregate({
      where: { companyId, ledgerAccountId: id, date: { lt: options.from } },
      _sum: { debit: true, credit: true },
    });
    opening = accountBalance(kind, { debit: before._sum.debit ?? 0, credit: before._sum.credit ?? 0 });
  }

  const lines = await prisma.journalLine.findMany({
    where: {
      companyId,
      ledgerAccountId: id,
      ...(options.from || options.to
        ? { date: { ...(options.from ? { gte: options.from } : {}), ...(options.to ? { lte: options.to } : {}) } }
        : {}),
    },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }, { position: "asc" }],
    take: HISTORY_LIMIT + 1,
  });
  const truncated = lines.length > HISTORY_LIMIT;
  const shown = lines.slice(0, HISTORY_LIMIT);
  const entries = await prisma.journalEntry.findMany({
    where: { id: { in: [...new Set(shown.map((l) => l.journalEntryId))] } },
  });
  const entryById = new Map(entries.map((e) => [e.id, e]));
  const linkOf = await sourceLinks(entries);
  const context = await lineContexts(shown, entryById);

  const withBalance = runningBalances(kind, shown, opening);
  const closing = withBalance.length ? withBalance[withBalance.length - 1].runningBalance : opening;
  const eligibility = accountOpeningEligibility({ kind, systemKey: account.systemKey, cashAndBankAccountId: account.cashAndBankAccountId });
  const cashOpening = account.cashAndBankAccountId
    ? await prisma.account.findFirst({ where: { id: account.cashAndBankAccountId }, select: { openingBalance: true, openingDate: true } })
    : null;
  return {
    /** Its opening balance (set here, or on the Cash & Bank Account), and whether it can be set here. */
    accountOpening: {
      amount: cashOpening ? cashOpening.openingBalance ?? 0 : await getAccountOpening(db(), companyId, account.id),
      date: cashOpening?.openingDate ?? (await getBooksStartDate(db(), companyId)),
      editable: eligibility.can,
      why: eligibility.can ? null : eligibility.why,
      cashAndBankAccountId: account.cashAndBankAccountId,
    },
    parties: await accountParties(companyId, account, kind, options.to),
    account: {
      id: account.id,
      name: cash?.name ?? account.name,
      code: account.code,
      kind,
      isBuiltIn: account.isBuiltIn,
      systemKey: account.systemKey,
      cashAndBankAccountId: account.cashAndBankAccountId,
      connectedTo: connectedToLabel(
        { kind, systemKey: account.systemKey, cashAndBankAccountId: account.cashAndBankAccountId },
        { cashAndBankName: cash?.name },
      ),
    },
    openingBalance: opening,
    closingBalance: closing,
    truncated,
    lines: withBalance.map((l) => {
      const entry = entryById.get(l.journalEntryId);
      return {
        id: l.id,
        date: l.date,
        journalEntryId: l.journalEntryId,
        memo: l.memo ?? entry?.memo ?? "",
        debit: l.debit,
        credit: l.credit,
        runningBalance: l.runningBalance,
        buildingId: l.buildingId,
        /** Who and where, in words: Tenant, Unit · Building, Owner / Supplier. */
        tenant: context.get(l.id)?.tenant ?? null,
        unit: context.get(l.id)?.unit ?? null,
        party: context.get(l.id)?.party ?? null,
        sourceType: entry?.sourceType ?? null,
        source: entry ? linkOf(entry) : null,
        isManual: entry?.isManual ?? false,
        number: entry?.number ?? null,
        isReversal: !!entry?.reversalOfId,
        isReversed: !!entry?.reversedAt,
      };
    }),
  };
}

/** Accounts read Owner by Owner, Supplier by Supplier, or Tenant by Tenant. */
const PARTY_ACCOUNTS: Record<string, "OWNER" | "SUPPLIER" | "TENANT"> = {
  OWNER_FUNDS_PAYABLE: "OWNER",
  UNCOLLECTED_OWNER_RENT: "OWNER",
  OWNER_RECEIVABLE: "OWNER",
  OWED_TO_UTILITY_PROVIDERS: "SUPPLIER",
  UNCOLLECTED_SUPPLIER_UTILITY: "SUPPLIER",
  RENT_RECEIVABLE: "TENANT",
  SECURITY_DEPOSITS_HELD: "TENANT",
};

/**
 * The Tenant behind each line, from what posted it: an Invoice or Payment
 * (its Tenant), or a Lease (deposit settlement / refund: its first Tenant).
 * Opening Balances and Manual Journals have none.
 */
async function tenantOfLines(lines: { journalEntryId: string }[]): Promise<Map<string, string>> {
  const entries = await prisma.journalEntry.findMany({
    where: { id: { in: [...new Set(lines.map((l) => l.journalEntryId))] } },
    select: { id: true, sourceType: true, sourceId: true },
  });
  const ids = (...types: string[]) => entries.filter((e) => types.includes(e.sourceType) && e.sourceId).map((e) => e.sourceId!);
  const [invoices, payments, leaseTenants] = await Promise.all([
    prisma.invoice.findMany({ where: { id: { in: ids(JOURNAL_SOURCE.INVOICE) } }, select: { id: true, tenantId: true } }),
    prisma.financialPayment.findMany({ where: { id: { in: ids(JOURNAL_SOURCE.PAYMENT, JOURNAL_SOURCE.PAYMENT_REFUND_KEPT) } }, select: { id: true, tenantId: true } }),
    prisma.leaseTenant.findMany({
      where: { leaseId: { in: ids(JOURNAL_SOURCE.DEPOSIT_SETTLEMENT, JOURNAL_SOURCE.SECURITY_DEPOSIT_REFUND) } },
      select: { leaseId: true, tenantId: true },
    }),
  ]);
  const bySource = new Map<string, string>([
    ...invoices.map((i) => [i.id, i.tenantId] as [string, string]),
    ...payments.map((p) => [p.id, p.tenantId] as [string, string]),
  ]);
  for (const lt of leaseTenants) if (!bySource.has(lt.leaseId)) bySource.set(lt.leaseId, lt.tenantId);
  const out = new Map<string, string>();
  for (const e of entries) {
    const t = e.sourceId ? bySource.get(e.sourceId) : undefined;
    if (t) out.set(e.id, t);
  }
  return out;
}

/**
 * The account's balance per Owner or Supplier (up to `to`), with a link to
 * each one's profile — null for accounts not kept that way.
 */
async function accountParties(
  companyId: string,
  account: { id: string; systemKey: string | null },
  kind: LedgerAccountKind,
  to?: Date,
) {
  const by = account.systemKey ? PARTY_ACCOUNTS[account.systemKey] : undefined;
  if (!by) return null;
  const lines = await prisma.journalLine.findMany({
    where: { companyId, ledgerAccountId: account.id, ...(to ? { date: { lte: to } } : {}) },
    select: { ownerId: true, supplierId: true, debit: true, credit: true, journalEntryId: true },
  });
  const tenantOfEntry = by === "TENANT" ? await tenantOfLines(lines) : new Map<string, string>();
  const totals = new Map<string, { debit: number; credit: number; lines: number }>();
  for (const l of lines) {
    const k = (by === "OWNER" ? l.ownerId : by === "SUPPLIER" ? l.supplierId : tenantOfEntry.get(l.journalEntryId)) ?? "";
    const t = totals.get(k) ?? { debit: 0, credit: 0, lines: 0 };
    t.debit += l.debit;
    t.credit += l.credit;
    t.lines += 1;
    totals.set(k, t);
  }
  const ids = [...totals.keys()].filter(Boolean);
  const names = new Map<string, { name: string; detail: string | null }>(
    by === "OWNER"
      ? (await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, phone: true } })).map((u) => [
          u.id,
          { name: u.name ?? "Owner", detail: u.phone ?? null },
        ])
      : by === "SUPPLIER"
        ? (await prisma.supplier.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, phone: true } })).map((s) => [
            s.id,
            { name: s.name, detail: s.phone ?? null },
          ])
        : (
            await prisma.tenant.findMany({
              where: { id: { in: ids } },
              select: { id: true, displayName: true, contactPhone: true, user: { select: { name: true, phone: true } } },
            })
          ).map((t) => [
            t.id,
            { name: t.user?.name?.trim() || t.displayName?.trim() || "Unnamed tenant", detail: t.user?.phone ?? t.contactPhone ?? null },
          ]),
  );
  const LABEL = { OWNER: "Owner", SUPPLIER: "Supplier", TENANT: "Tenant" } as const;
  const PATH = { OWNER: "owners", SUPPLIER: "suppliers", TENANT: "tenants" } as const;
  const rows = [...totals]
    .map(([id, t]) => ({
      id: id || null,
      name: id
        ? names.get(id)?.name ?? LABEL[by]
        : by === "TENANT"
          ? "Opening Balances and Manual Journals"
          : `No ${LABEL[by]} recorded`,
      detail: id ? names.get(id)?.detail ?? null : null,
      href: id ? `/dashboard/admin/${PATH[by]}/${id}` : null,
      lines: t.lines,
      balance: accountBalance(kind, { debit: roundMoney(t.debit), credit: roundMoney(t.credit) }),
    }))
    .filter((r) => Math.round(r.balance * 100) !== 0 || r.lines > 0)
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
  return { by, rows };
}

/** One Journal Entry with its lines and account names. */
export async function getJournalEntryDetail(companyId: string, id: string) {
  // ----- brief 9 SW ----- a Module's Book shows only while the Company may read that Module
  if (!(await journalEntryVisible(companyId, id, "read"))) throw new JournalRuleError("Journal Entry not found");
  // ----- end brief 9 SW -----
  const entry = await prisma.journalEntry.findFirst({ where: { id, companyId } });
  if (!entry) throw new JournalRuleError("Journal Entry not found");
  const lines = await prisma.journalLine.findMany({
    where: { journalEntryId: entry.id },
    orderBy: { position: "asc" },
    include: { ledgerAccount: { select: { id: true, name: true, code: true, kind: true, cashAndBankAccountId: true } } },
  });
  const cashIds = lines.map((l) => l.ledgerAccount.cashAndBankAccountId).filter((x): x is string => !!x);
  const cash = cashIds.length
    ? await prisma.account.findMany({ where: { id: { in: cashIds } }, select: { id: true, name: true } })
    : [];
  const cashName = new Map(cash.map((c) => [c.id, c.name]));
  const linkOf = await sourceLinks([entry]);
  return {
    ...entry,
    source: linkOf(entry),
    lines: lines.map((l) => ({
      id: l.id,
      debit: l.debit,
      credit: l.credit,
      memo: l.memo,
      ledgerAccount: {
        ...l.ledgerAccount,
        name: (l.ledgerAccount.cashAndBankAccountId && cashName.get(l.ledgerAccount.cashAndBankAccountId)) || l.ledgerAccount.name,
      },
    })),
  };
}

// --------------------------------------------------------- Manual Journals

export async function listManualJournals(companyId: string, options: { skip?: number; take?: number } = {}) {
  const take = Math.min(Math.max(options.take ?? 50, 1), 200);
  const skip = Math.max(options.skip ?? 0, 0);
  const where = { companyId, isManual: true };
  const [entries, total] = await Promise.all([
    prisma.journalEntry.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      skip,
      take,
      include: {
        lines: {
          orderBy: { position: "asc" },
          include: { ledgerAccount: { select: { id: true, name: true, code: true, cashAndBankAccountId: true } } },
        },
      },
    }),
    prisma.journalEntry.count({ where }),
  ]);
  const cashIds = entries
    .flatMap((e) => e.lines.map((l) => l.ledgerAccount.cashAndBankAccountId))
    .filter((x): x is string => !!x);
  const cash = cashIds.length
    ? await prisma.account.findMany({ where: { id: { in: [...new Set(cashIds)] } }, select: { id: true, name: true } })
    : [];
  const cashName = new Map(cash.map((c) => [c.id, c.name]));
  return {
    total,
    entries: entries.map((e) => ({
      id: e.id,
      number: e.number,
      date: e.date,
      memo: e.memo,
      totalAmount: e.totalAmount,
      reversedAt: e.reversedAt,
      reversedById: e.reversedById,
      reason: e.reason,
      createdAt: e.createdAt,
      lines: e.lines.map((l) => ({
        id: l.id,
        debit: l.debit,
        credit: l.credit,
        memo: l.memo,
        ledgerAccountId: l.ledgerAccountId,
        accountName:
          (l.ledgerAccount.cashAndBankAccountId && cashName.get(l.ledgerAccount.cashAndBankAccountId)) ||
          l.ledgerAccount.name,
        accountCode: l.ledgerAccount.code,
      })),
    })),
  };
}

/**
 * An admin's Manual Journal: dated, balanced, with a memo, after the Books
 * Start Date. Lines on a Cash & Bank Account's Ledger Account also move that
 * account (in the same transaction), so the two keep agreeing.
 */
export async function createManualJournal(
  tx: Db,
  companyId: string,
  input: Parameters<typeof planManualJournal>[0],
  createdById?: string | null,
): Promise<JournalEntry> {
  const plan = planManualJournal(input);
  const accounts = await tx.ledgerAccount.findMany({
    // The Company's Book only: a Manual Journal never writes to an association's Book (ADR-045 control 1).
    where: { companyId, ...COMPANY_BOOK, id: { in: plan.lines.map((l) => l.ledgerAccountId) } },
  });
  const byId = new Map(accounts.map((a) => [a.id, a]));
  for (const line of plan.lines) {
    const account = byId.get(line.ledgerAccountId);
    if (!account) throw new JournalRuleError("Ledger Account not found");
    if (!account.isActive) throw new JournalRuleError(`“${account.name}” is deactivated`);
  }

  const settings = await ensureBooksSettings(tx, companyId);
  const counter = await tx.booksSettings.update({
    where: { id: settings.id },
    data: { lastManualJournalNumber: { increment: 1 } },
  });
  const result = await postJournalEntry(
    tx,
    {
      companyId,
      date: plan.date,
      source: { type: JOURNAL_SOURCE.MANUAL },
      memo: plan.memo,
      lines: plan.lines.map((l) => ({
        ledgerAccountId: l.ledgerAccountId,
        debit: l.debit,
        credit: l.credit,
        memo: l.memo,
      })),
      createdById,
    },
    { strict: true, number: counter.lastManualJournalNumber, isManual: true },
  );
  if (result.status !== "POSTED") throw new JournalRuleError("The Manual Journal could not be posted");

  await postCashAndBank(tx, {
    companyId,
    entries: planManualJournalCashEntries(
      plan.lines.map((l) => ({ ...l, cashAndBankAccountId: byId.get(l.ledgerAccountId)?.cashAndBankAccountId })),
    ),
    description: `Manual Journal MJ-${String(counter.lastManualJournalNumber).padStart(4, "0")}: ${plan.memo}`,
    referenceType: CASH_AND_BANK_REFERENCE.MANUAL_JOURNAL,
    referenceId: result.entry.id,
    requireActive: true,
    requireFunds: true,
  });
  return result.entry;
}

/** Reverse a Manual Journal (with a reason): opposite entry + its cash taken back. */
export async function reverseManualJournal(
  tx: Db,
  companyId: string,
  entryId: string,
  input: { reason?: unknown },
  createdById?: string | null,
) {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason) throw new JournalRuleError("Give a reason for the Reversal");
  const entry = await tx.journalEntry.findFirst({ where: { id: entryId, companyId, isManual: true } });
  if (!entry) throw new JournalRuleError("Manual Journal not found");
  const { reversal } = await reverseJournalEntryById(tx, { companyId, entryId, reason, createdById });
  const posted = await tx.accountTransaction.findMany({
    where: { companyId, referenceType: CASH_AND_BANK_REFERENCE.MANUAL_JOURNAL, referenceId: entry.id },
    select: { accountId: true, type: true, amount: true },
  });
  await postCashAndBank(tx, {
    companyId,
    entries: reverseEntries(posted),
    description: `Manual Journal MJ-${String(entry.number ?? 0).padStart(4, "0")} reversed: ${reason}`,
    referenceType: CASH_AND_BANK_REFERENCE.MANUAL_JOURNAL_REVERSAL,
    referenceId: entry.id,
  });
  return reversal;
}
