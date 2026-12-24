import { Module, type DynamicModule } from "@nestjs/common";
import {
  getBalanceSheet,
  getBooksSettings,
  getChart,
  getExpensesBreakdown,
  getHealthCheck,
  getJournalEntry,
  getLedgerAccountHistoryHandler,
  getLedgerAccounts,
  getManualJournals,
  getOpeningBalancesHandler,
  getProfitAndLoss,
  getSplitProblems,
  getSystemStartChangePreview,
  getSystemStartPreview,
  getTenantBalances,
  getTenantReceivable,
  getTrialBalance,
} from "@/controller/admin/accounting/AccountingController";
import { ACCOUNTING_READ_HANDLERS, type AccountingReadHandlers } from "./application/accounting-reads";
import { AccountingReadsController } from "./presentation/accounting-reads.controller";

/** The handlers, bound to the port by token. */
export const accountingReadHandlers: AccountingReadHandlers = {
  getBalanceSheet,
  getBooksSettings,
  getChart,
  getExpensesBreakdown,
  getHealthCheck,
  getJournalEntry,
  getLedgerAccountHistoryHandler,
  getLedgerAccounts,
  getManualJournals,
  getOpeningBalancesHandler,
  getProfitAndLoss,
  getSplitProblems,
  getSystemStartChangePreview,
  getSystemStartPreview,
  getTenantBalances,
  getTenantReceivable,
  getTrialBalance,
} as unknown as AccountingReadHandlers;

/**
 * THE BOOKS: the reads and reports of /accounting, on the admin mount. The module registers the routes and nothing in front
 * of them: the guard chain is the composition root's.
 */
@Module({})
export class AccountingModule {
  static register(): DynamicModule {
    return {
      module: AccountingModule,
      controllers: [AccountingReadsController],
      providers: [{ provide: ACCOUNTING_READ_HANDLERS, useValue: accountingReadHandlers }],
    };
  }
}
