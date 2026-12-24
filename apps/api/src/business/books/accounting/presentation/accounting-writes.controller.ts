import { Controller, Inject, Patch, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { ACCOUNTING_WRITE_HANDLERS, type AccountingWriteHandlers } from "../application/accounting-writes";
import { ACCOUNTING_WRITE_ROUTES } from "./accounting.routes";

/**
 * THE SAVES OF THE BOOKS ON NESTJS (ADR-060): every PUT, POST and PATCH of Accounting.Routes.ts, on the admin mount, through
 * the handler its Express router called, in that router's order. Each handler sets its own status.
 */
@Controller()
export class AccountingWritesController {
  constructor(@Inject(ACCOUNTING_WRITE_HANDLERS) private readonly handlers: AccountingWriteHandlers) {}

  /** PUT /accounting/settings (putBooksSettings). It posts the records waiting since the new date before it answers. */
  @Put(ACCOUNTING_WRITE_ROUTES.SETTINGS)
  saveSettings(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.putBooksSettings(req as never, res as never);
  }

  /** POST /accounting/catch-up (postBooksCatchUp). */
  @Post(ACCOUNTING_WRITE_ROUTES.CATCH_UP)
  catchUp(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postBooksCatchUp(req as never, res as never);
  }

  /** POST /accounting/system-start/change (postSystemStartChange). */
  @Post(ACCOUNTING_WRITE_ROUTES.SYSTEM_START_CHANGE)
  changeSystemStart(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postSystemStartChange(req as never, res as never);
  }

  /** POST /accounting/payments/:paymentId/split (postFixPaymentSplit). */
  @Post(ACCOUNTING_WRITE_ROUTES.PAYMENT_SPLIT)
  fixPaymentSplit(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postFixPaymentSplit(req as never, res as never);
  }

  /** POST /accounting/ledger-accounts (postLedgerAccount). */
  @Post(ACCOUNTING_WRITE_ROUTES.LEDGER_ACCOUNTS)
  addLedgerAccount(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postLedgerAccount(req as never, res as never);
  }

  /** PATCH /accounting/ledger-accounts/:ledgerAccountId (patchLedgerAccount). */
  @Patch(ACCOUNTING_WRITE_ROUTES.LEDGER_ACCOUNT_BY_ID)
  updateLedgerAccount(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.patchLedgerAccount(req as never, res as never);
  }

  /** PUT /accounting/ledger-accounts/:ledgerAccountId/opening (putLedgerAccountOpening). */
  @Put(ACCOUNTING_WRITE_ROUTES.LEDGER_ACCOUNT_OPENING)
  setLedgerAccountOpening(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.putLedgerAccountOpening(req as never, res as never);
  }

  /** POST /accounting/manual-journals (postManualJournal). */
  @Post(ACCOUNTING_WRITE_ROUTES.MANUAL_JOURNALS)
  postManualJournal(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postManualJournal(req as never, res as never);
  }

  /** POST /accounting/manual-journals/:entryId/reverse (postReverseManualJournal). */
  @Post(ACCOUNTING_WRITE_ROUTES.MANUAL_JOURNAL_REVERSE)
  reverseManualJournal(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postReverseManualJournal(req as never, res as never);
  }

  /** POST /accounting/opening-balances/confirm (postConfirmOpeningBalances). */
  @Post(ACCOUNTING_WRITE_ROUTES.OPENING_BALANCES_CONFIRM)
  confirmOpeningBalances(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postConfirmOpeningBalances(req as never, res as never);
  }

  /** POST /accounting/opening-balances/reopen (postReopenOpeningBalances). */
  @Post(ACCOUNTING_WRITE_ROUTES.OPENING_BALANCES_REOPEN)
  reopenOpeningBalances(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.postReopenOpeningBalances(req as never, res as never);
  }
}
