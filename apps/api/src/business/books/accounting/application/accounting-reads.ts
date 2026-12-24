/**
 * THE READS OF THE BOOKS ON NESTJS: the port the controller is given.
 *
 * The handlers are AccountingController.ts's, which stays where it is: it also holds the handlers of the saves
 * (./accounting-writes.ts). Each reads the request and writes the response itself, exactly as it did behind the Express router. The
 * controller is given them by token; the guard chain is the composition root's (src/routes/nest/binders/accounting.ts).
 *
 * The request and response are the Express objects Nest hands the controller (`@Req()`, `@Res()`); this layer names no
 * package, so their types are opaque here.
 */
export const ACCOUNTING_READ_HANDLERS = Symbol("ACCOUNTING_READ_HANDLERS");

export type AccountingReadHandler = (req: never, res: never) => Promise<unknown>;

export interface AccountingReadHandlers {
  getBooksSettings: AccountingReadHandler;
  getSystemStartPreview: AccountingReadHandler;
  getSystemStartChangePreview: AccountingReadHandler;
  getChart: AccountingReadHandler;
  getTenantBalances: AccountingReadHandler;
  getTenantReceivable: AccountingReadHandler;
  getSplitProblems: AccountingReadHandler;
  getLedgerAccounts: AccountingReadHandler;
  getLedgerAccountHistoryHandler: AccountingReadHandler;
  getJournalEntry: AccountingReadHandler;
  getManualJournals: AccountingReadHandler;
  getOpeningBalancesHandler: AccountingReadHandler;
  getBalanceSheet: AccountingReadHandler;
  getProfitAndLoss: AccountingReadHandler;
  getExpensesBreakdown: AccountingReadHandler;
  getTrialBalance: AccountingReadHandler;
  getHealthCheck: AccountingReadHandler;
}
