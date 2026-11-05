import { Router } from "express";
import {
  getBalanceSheet,
  getBooksSettings,
  getChart,
  getExpensesBreakdown,
  getHealthCheck,
  getOpeningBalancesHandler,
  getProfitAndLoss,
  getSystemStartChangePreview,
  getSystemStartPreview,
  getTenantBalances,
  getTenantReceivable,
  getSplitProblems,
  postFixPaymentSplit,
  postSystemStartChange,
  getTrialBalance,
  postBooksCatchUp,
  postConfirmOpeningBalances,
  postReopenOpeningBalances,
  getJournalEntry,
  getLedgerAccountHistoryHandler,
  getLedgerAccounts,
  getManualJournals,
  patchLedgerAccount,
  postLedgerAccount,
  postManualJournal,
  postReverseManualJournal,
  putBooksSettings,
  putLedgerAccountOpening,
} from "@/controller/admin/accounting/AccountingController";

/**
 * The books. Mounted on the admin router only: Building Managers have no
 * access to accounting.
 */
const AccountingRoute = Router({ mergeParams: true });

AccountingRoute.get("/settings", getBooksSettings);
AccountingRoute.put("/settings", putBooksSettings);
AccountingRoute.post("/catch-up", postBooksCatchUp);
AccountingRoute.get("/system-start/preview", getSystemStartPreview);
AccountingRoute.get("/system-start/change-preview", getSystemStartChangePreview);
AccountingRoute.post("/system-start/change", postSystemStartChange);
AccountingRoute.get("/chart", getChart);
AccountingRoute.get("/tenant-balances", getTenantBalances);
AccountingRoute.get("/tenant-receivable", getTenantReceivable);
AccountingRoute.get("/split-problems", getSplitProblems);
AccountingRoute.post("/payments/:paymentId/split", postFixPaymentSplit);
AccountingRoute.get("/ledger-accounts", getLedgerAccounts);
AccountingRoute.post("/ledger-accounts", postLedgerAccount);
AccountingRoute.patch("/ledger-accounts/:ledgerAccountId", patchLedgerAccount);
AccountingRoute.put("/ledger-accounts/:ledgerAccountId/opening", putLedgerAccountOpening);
AccountingRoute.get("/ledger-accounts/:ledgerAccountId/history", getLedgerAccountHistoryHandler);
AccountingRoute.get("/journal-entries/:entryId", getJournalEntry);
AccountingRoute.get("/manual-journals", getManualJournals);
AccountingRoute.post("/manual-journals", postManualJournal);
AccountingRoute.post("/manual-journals/:entryId/reverse", postReverseManualJournal);
AccountingRoute.get("/opening-balances", getOpeningBalancesHandler);
AccountingRoute.post("/opening-balances/confirm", postConfirmOpeningBalances);
AccountingRoute.post("/opening-balances/reopen", postReopenOpeningBalances);
AccountingRoute.get("/reports/balance-sheet", getBalanceSheet);
AccountingRoute.get("/reports/profit-and-loss", getProfitAndLoss);
AccountingRoute.get("/reports/expenses", getExpensesBreakdown);
AccountingRoute.get("/reports/trial-balance", getTrialBalance);
AccountingRoute.get("/reports/health-check", getHealthCheck);

export default AccountingRoute;
