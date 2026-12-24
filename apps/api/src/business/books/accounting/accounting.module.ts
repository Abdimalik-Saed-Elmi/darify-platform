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
  patchLedgerAccount,
  postBooksCatchUp,
  postConfirmOpeningBalances,
  postFixPaymentSplit,
  postLedgerAccount,
  postManualJournal,
  postReopenOpeningBalances,
  postReverseManualJournal,
  postSystemStartChange,
  putBooksSettings,
  putLedgerAccountOpening,
} from "@/controller/admin/accounting/AccountingController";
import { ACCOUNTING_READ_HANDLERS, type AccountingReadHandlers } from "./application/accounting-reads";
import { ACCOUNTING_WRITE_HANDLERS, type AccountingWriteHandlers } from "./application/accounting-writes";
import { AccountingReadsController } from "./presentation/accounting-reads.controller";
import { AccountingWritesController } from "./presentation/accounting-writes.controller";

/** The handlers of the reads, bound to the port by token. */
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

/** The handlers of the saves. */
export const accountingWriteHandlers: AccountingWriteHandlers = {
  putBooksSettings,
  postBooksCatchUp,
  postSystemStartChange,
  postFixPaymentSplit,
  postLedgerAccount,
  patchLedgerAccount,
  putLedgerAccountOpening,
  postManualJournal,
  postReverseManualJournal,
  postConfirmOpeningBalances,
  postReopenOpeningBalances,
} as unknown as AccountingWriteHandlers;

/**
 * THE BOOKS: every route of /accounting, on the admin mount. The module registers the routes and nothing in front
 * of them: the guard chain is the composition root's.
 */
@Module({})
export class AccountingModule {
  static register(): DynamicModule {
    return {
      module: AccountingModule,
      controllers: [AccountingReadsController, AccountingWritesController],
      providers: [
        { provide: ACCOUNTING_READ_HANDLERS, useValue: accountingReadHandlers },
        { provide: ACCOUNTING_WRITE_HANDLERS, useValue: accountingWriteHandlers },
      ],
    };
  }
}
