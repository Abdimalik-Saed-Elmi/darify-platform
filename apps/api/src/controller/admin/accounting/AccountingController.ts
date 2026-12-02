import { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import type { AuthRequest } from "@/types/authTypes";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { JournalRuleError } from "@/services/books/journal-rules";
import { getBooksStartDate } from "@/services/books/books.service";
import { previousPeriod } from "@/services/books/financial-statements";
import { tenantBalances, tenantReceivableByTenant } from "@/services/books/books-subledgers.service";
import { fixPaymentSplit, listSplitProblems } from "@/services/financial/payment-split.service";
import {
  confirmOpeningBalances,
  gatherOpeningLines,
  getOpeningBalances,
  prepareOpeningBalances,
  reopenOpeningBalances,
} from "@/services/books/opening-balances.service";
import {
  getBalanceSheetReport,
  getBooksHealthCheck,
  getExpensesBreakdownReport,
  getProfitAndLossReport,
  getTrialBalanceReport,
} from "@/services/report/accounting-reports.service";
import { stockSubledger } from "@/services/books/ports/subledger-port";
import { businessDayKey, zonedTimeToUtc } from "@/utils/business-timezone";
import { companyTimeZone } from "@/areas/platform/company-time-zone";
import {
  catchUpBooks,
  changeSystemStartDate,
  createLedgerAccount,
  createManualJournal,
  getBooksSettingsView,
  getChartOfAccounts,
  getJournalEntryDetail,
  getLedgerAccountHistory,
  listManualJournals,
  listPostableLedgerAccounts,
  previewSystemStart,
  previewSystemStartChange,
  reverseManualJournal,
  setBooksStartDate,
  setLedgerAccountOpening,
  updateLedgerAccount,
} from "@/services/books/accounting.service";
import { recordIdPattern } from "@/utils/record-id";

// The id shape of THIS process's database (utils/record-id.ts): this file's own regex on MongoDB, cuid() on PostgreSQL.
const BUILDING_ID_PATTERN = recordIdPattern(/^[a-f0-9]{24}$/i);

/** Accounting (admin only): Chart of Accounts, account history, Manual Journals, Books settings. */

const ruleMessage = (err: unknown): string | null =>
  err instanceof JournalRuleError ? err.message : cashAndBankRuleMessage(err);

function handle(
  name: string,
  work: (req: Request, companyId: string) => Promise<{ status?: number; data: unknown; message?: string }>,
) {
  return async (req: Request, res: Response) => {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;
      const out = await work(req, companyId);
      return res
        .status(out.status ?? 200)
        .json({ success: true, data: out.data, ...(out.message ? { message: out.message } : {}) });
    } catch (error) {
      const message = ruleMessage(error);
      if (message) {
        const status = /^(Ledger Account|Journal Entry|Manual Journal) not found/.test(message) ? 404 : 400;
        return res.status(status).json({ success: false, error: message });
      }
      logger.error(`Accounting: ${name} failed:`, error);
      return res.status(500).json({ success: false, error: `Failed to ${name}` });
    }
  };
}

const userId = (req: Request) => (req as AuthRequest).user?.id ?? null;

const parseDay = (value: unknown, endOfDay = false): Date | undefined => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  return new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
};

/** GET /accounting/settings */
export const getBooksSettings = handle("load Books settings", async (_req, companyId) => ({
  data: await getBooksSettingsView(companyId),
}));

/** PUT /accounting/settings { booksStartDate: "YYYY-MM-DD" } */
export const putBooksSettings = handle("save the System Start Date", async (req, companyId) => ({
  data: await setBooksStartDate(companyId, req.body?.booksStartDate, userId(req)),
  message: "System Start Date saved",
}));

/** GET /accounting/system-start/preview?date=YYYY-MM-DD — what that date would do, before saving it. */
export const getSystemStartPreview = handle("preview the System Start Date", async (req, companyId) => ({
  data: await previewSystemStart(companyId, req.query.date),
}));

/** GET /accounting/system-start/change-preview?date=YYYY-MM-DD — what changing a started date would do. */
export const getSystemStartChangePreview = handle("preview the date change", async (req, companyId) => ({
  data: await previewSystemStartChange(companyId, req.query.date),
}));

/** POST /accounting/system-start/change { date, reason } — change a started System Start Date. */
export const postSystemStartChange = handle("change the System Start Date", async (req, companyId) => ({
  data: await changeSystemStartDate(companyId, req.body ?? {}, userId(req)),
  message: "System Start Date changed",
}));

/** POST /accounting/catch-up — post the records since the start that are still waiting. */
export const postBooksCatchUp = handle("post the waiting records", async (req, companyId) => ({
  data: await catchUpBooks(companyId, userId(req)),
  message: "Waiting records posted to the books",
}));

/** GET /accounting/tenant-balances — Tenant Receivable by charge, Security Deposits received / not yet. */
export const getTenantBalances = handle("load the Tenant balances", async (_req, companyId) => ({
  data: await tenantBalances(prisma as unknown as Prisma.TransactionClient, companyId),
}));

/** GET /accounting/tenant-receivable — Tenant Receivable per Tenant, by charge, with aging. */
export const getTenantReceivable = handle("load the Tenant Receivable", async (_req, companyId) => ({
  data: await tenantReceivableByTenant(prisma as unknown as Prisma.TransactionClient, companyId),
}));

/** GET /accounting/split-problems — Invoices whose Payments pay a charge more than it billed. */
export const getSplitProblems = handle("check payment splits", async (_req, companyId) => ({
  data: await listSplitProblems(prisma as unknown as Prisma.TransactionClient, companyId),
}));

/** POST /accounting/payments/:paymentId/split { RENT, SECURITY_DEPOSIT, WATER, ELECTRICITY, WASTE } */
export const postFixPaymentSplit = handle("fix the payment split", async (req, companyId) => ({
  data: await withCashAndBankTransaction((tx) =>
    fixPaymentSplit(tx, { companyId, paymentId: req.params.paymentId, split: req.body ?? {}, userId: userId(req) }),
  ),
  message: "Payment split fixed",
}));

/** GET /accounting/chart */
export const getChart = handle("load the Chart of Accounts", async (_req, companyId) => ({
  data: await getChartOfAccounts(companyId),
}));

/** GET /accounting/ledger-accounts — active accounts for pickers. */
export const getLedgerAccounts = handle("load Ledger Accounts", async (_req, companyId) => ({
  data: await listPostableLedgerAccounts(companyId),
}));

/** POST /accounting/ledger-accounts { name, kind } */
export const postLedgerAccount = handle("add the Ledger Account", async (req, companyId) => ({
  status: 201,
  data: await createLedgerAccount(companyId, req.body ?? {}),
  message: "Ledger Account added",
}));

/** PATCH /accounting/ledger-accounts/:id { name?, isActive? } */
export const patchLedgerAccount = handle("update the Ledger Account", async (req, companyId) => ({
  data: await updateLedgerAccount(companyId, req.params.ledgerAccountId, req.body ?? {}),
  message: "Ledger Account updated",
}));

/** PUT /accounting/ledger-accounts/:id/opening { amount } — 0 clears it. */
export const putLedgerAccountOpening = handle("set the opening balance", async (req, companyId) => ({
  data: await setLedgerAccountOpening(companyId, req.params.ledgerAccountId, req.body ?? {}, userId(req)),
  message: "Opening balance saved",
}));

/** GET /accounting/ledger-accounts/:id/history?from=YYYY-MM-DD&to=YYYY-MM-DD */
export const getLedgerAccountHistoryHandler = handle("load the account history", async (req, companyId) => ({
  data: await getLedgerAccountHistory(companyId, req.params.ledgerAccountId, {
    from: parseDay(req.query.from),
    to: parseDay(req.query.to, true),
  }),
}));

/** GET /accounting/journal-entries/:id */
export const getJournalEntry = handle("load the Journal Entry", async (req, companyId) => ({
  data: await getJournalEntryDetail(companyId, req.params.entryId),
}));

/** GET /accounting/manual-journals?skip&take */
export const getManualJournals = handle("load Manual Journals", async (req, companyId) => ({
  data: await listManualJournals(companyId, {
    skip: Number(req.query.skip) || 0,
    take: Number(req.query.take) || 50,
  }),
}));

/** POST /accounting/manual-journals { date, memo, lines: [{ ledgerAccountId, debit, credit, memo? }] } */
export const postManualJournal = handle("post the Manual Journal", async (req, companyId) => ({
  status: 201,
  data: await withCashAndBankTransaction((tx) => createManualJournal(tx, companyId, req.body ?? {}, userId(req))),
  message: "Manual Journal posted",
}));

/** POST /accounting/manual-journals/:entryId/reverse { reason } */
export const postReverseManualJournal = handle("reverse the Manual Journal", async (req, companyId) => ({
  data: await withCashAndBankTransaction((tx) =>
    reverseManualJournal(tx, companyId, req.params.entryId, req.body ?? {}, userId(req)),
  ),
  message: "Manual Journal reversed",
}));

// ------------------------------------------------------- Opening Balances

/** GET /accounting/opening-balances — the pre-fill (draft) or the confirmed entry. */
export const getOpeningBalancesHandler = handle("load the Opening Balances", async (_req, companyId) => {
  await prepareOpeningBalances(prisma as unknown as Prisma.TransactionClient, companyId);
  await stockSubledger().openLegacyItems(companyId);
  return { data: await getOpeningBalances(prisma as unknown as Prisma.TransactionClient, companyId) };
});

/** POST /accounting/opening-balances/confirm { amounts: { [lineKey]: number }, memo? } */
export const postConfirmOpeningBalances = handle("confirm the Opening Balances", async (req, companyId) => {
  const db = prisma as unknown as Prisma.TransactionClient;
  await prepareOpeningBalances(db, companyId);
  await stockSubledger().openLegacyItems(companyId);
  const start = await getBooksStartDate(db, companyId);
  if (!start) throw new JournalRuleError("Set the Books Start Date before the Opening Balances");
  // Worked out outside the transaction (many reads); the transaction re-checks "once" and posts.
  const { lines: drafts } = await gatherOpeningLines(db, companyId, start);
  const { entry } = await withCashAndBankTransaction((tx) =>
    confirmOpeningBalances(tx, companyId, req.body ?? {}, { createdById: userId(req), drafts }),
  );
  return { status: 201, data: { entryId: entry.id }, message: "Opening Balances confirmed" };
});

/** POST /accounting/opening-balances/reopen { reason } — reverses the opening entry (and catch-ups). */
export const postReopenOpeningBalances = handle("re-open the Opening Balances", async (req, companyId) => {
  const out = await withCashAndBankTransaction((tx) =>
    reopenOpeningBalances(tx, companyId, req.body ?? {}, { createdById: userId(req) }),
  );
  return { data: { reversalId: out.reversal.id, catchUpsReversed: out.catchUpsReversed }, message: "Opening Balances re-opened" };
});

// ---------------------------------------------------------------- Reports

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "YYYY-MM-DD" → that day's start (or end) in the Company's zone (Brief 15 A: never BUSINESS_TZ). */
function businessDayBound(value: unknown, endOfDay: boolean, timeZone: string): Date | null {
  if (typeof value !== "string") return null;
  const m = DAY_RE.exec(value.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return endOfDay
    ? zonedTimeToUtc(y, mo, d, 23, 59, 59, 999, timeZone)
    : zonedTimeToUtc(y, mo, d, 0, 0, 0, 0, timeZone);
}

/** Today ("YYYY-MM-DD") in the Company's zone. */
function todayKey(timeZone: string): string {
  return businessDayKey(new Date(), timeZone);
}

function dayParam(value: unknown, fallback: string): string {
  return typeof value === "string" && DAY_RE.test(value.trim()) ? value.trim() : fallback;
}

/** GET /accounting/reports/balance-sheet?asOf=YYYY-MM-DD */
export const getBalanceSheet = handle("load the Balance Sheet", async (req, companyId) => {
  const tz = await companyTimeZone(prisma, companyId);
  const asOf = dayParam(req.query.asOf, todayKey(tz));
  return {
    data: {
      asOfDay: asOf,
      ...(await getBalanceSheetReport(prisma as unknown as Prisma.TransactionClient, companyId, businessDayBound(asOf, true, tz)!)),
    },
  };
});

/** GET /accounting/reports/profit-and-loss?from&to&compare=1 */
export const getProfitAndLoss = handle("load the Profit & Loss", async (req, companyId) => {
  const tz = await companyTimeZone(prisma, companyId);
  const today = todayKey(tz);
  const from = dayParam(req.query.from, `${today.slice(0, 8)}01`);
  const to = dayParam(req.query.to, today);
  if (from > to) throw new JournalRuleError("The period starts after it ends");
  const compare = req.query.compare === "1" || req.query.compare === "true";
  const prev = compare ? previousPeriod(from, to) : null;
  const data = await getProfitAndLossReport(prisma as unknown as Prisma.TransactionClient, companyId, {
    from: businessDayBound(from, false, tz)!,
    to: businessDayBound(to, true, tz)!,
    previous: prev ? { from: businessDayBound(prev.from, false, tz)!, to: businessDayBound(prev.to, true, tz)! } : null,
  });
  return { data: { fromDay: from, toDay: to, previousDays: prev, ...data } };
});

/** GET /accounting/reports/expenses?from&to&buildingId */
export const getExpensesBreakdown = handle("load the Expenses report", async (req, companyId) => {
  const tz = await companyTimeZone(prisma, companyId);
  const today = todayKey(tz);
  const from = dayParam(req.query.from, `${today.slice(0, 8)}01`);
  const to = dayParam(req.query.to, today);
  if (from > to) throw new JournalRuleError("The period starts after it ends");
  // Ticket 54 (BROKEN-81-CAUSES cause B): the hand-written ObjectId regex here refused every cuid, and
  // a refused id is not a 400 - it falls to null and the report answers the WHOLE company's expenses
  // under one building's name, 200 on both databases. BUILDING_ID_PATTERN is this line's own regex on
  // MongoDB (unchanged) and cuid() on PostgreSQL, so a real Building's id filters on both.
  const buildingId = typeof req.query.buildingId === "string" && BUILDING_ID_PATTERN.test(req.query.buildingId) ? req.query.buildingId : null;
  const data = await getExpensesBreakdownReport(prisma as unknown as Prisma.TransactionClient, companyId, {
    from: businessDayBound(from, false, tz)!,
    to: businessDayBound(to, true, tz)!,
    buildingId,
  });
  return { data: { fromDay: from, toDay: to, ...data } };
});

/** GET /accounting/reports/trial-balance?asOf=YYYY-MM-DD */
export const getTrialBalance = handle("load the Account balances", async (req, companyId) => {
  const tz = await companyTimeZone(prisma, companyId);
  const asOf = dayParam(req.query.asOf, todayKey(tz));
  return {
    data: {
      asOfDay: asOf,
      ...(await getTrialBalanceReport(prisma as unknown as Prisma.TransactionClient, companyId, businessDayBound(asOf, true, tz)!)),
    },
  };
});

/** GET /accounting/reports/health-check — today's books against their records. */
export const getHealthCheck = handle("run the books health check", async (_req, companyId) => {
  await stockSubledger().openLegacyItems(companyId);
  return { data: await getBooksHealthCheck(prisma as unknown as Prisma.TransactionClient, companyId) };
});
