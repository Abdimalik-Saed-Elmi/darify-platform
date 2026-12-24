/**
 * THE SAVES OF THE BOOKS ON NESTJS: the port the controller is given.
 *
 * The handlers are AccountingController.ts's, which stays where it is, beside those of the reads (./accounting-reads.ts).
 * Each checks its input by hand, opens its own transaction and writes the response itself, exactly as it did behind the
 * Express router.
 */
export const ACCOUNTING_WRITE_HANDLERS = Symbol("ACCOUNTING_WRITE_HANDLERS");

export type AccountingWriteHandler = (req: never, res: never) => Promise<unknown>;

export interface AccountingWriteHandlers {
  putBooksSettings: AccountingWriteHandler;
  postBooksCatchUp: AccountingWriteHandler;
  postSystemStartChange: AccountingWriteHandler;
  postFixPaymentSplit: AccountingWriteHandler;
  postLedgerAccount: AccountingWriteHandler;
  patchLedgerAccount: AccountingWriteHandler;
  putLedgerAccountOpening: AccountingWriteHandler;
  postManualJournal: AccountingWriteHandler;
  postReverseManualJournal: AccountingWriteHandler;
  postConfirmOpeningBalances: AccountingWriteHandler;
  postReopenOpeningBalances: AccountingWriteHandler;
}
