import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { ACCOUNTING_READ_HANDLERS, type AccountingReadHandlers } from "../application/accounting-reads";
import { ACCOUNTING_READ_ROUTES } from "./accounting.routes";

/**
 * THE READS OF THE BOOKS ON NESTJS (ADR-060): every GET of Accounting.Routes.ts, on the admin mount, through the handler its
 * Express router called, in that router's order.
 */
@Controller()
export class AccountingReadsController {
  constructor(@Inject(ACCOUNTING_READ_HANDLERS) private readonly handlers: AccountingReadHandlers) {}

  /** GET /accounting/settings (getBooksSettings). It may start the background posting of waiting records. */
  @Get(ACCOUNTING_READ_ROUTES.SETTINGS)
  settings(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getBooksSettings(req as never, res as never);
  }

  /** GET /accounting/system-start/preview (getSystemStartPreview). */
  @Get(ACCOUNTING_READ_ROUTES.SYSTEM_START_PREVIEW)
  systemStartPreview(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSystemStartPreview(req as never, res as never);
  }

  /** GET /accounting/system-start/change-preview (getSystemStartChangePreview). */
  @Get(ACCOUNTING_READ_ROUTES.SYSTEM_START_CHANGE_PREVIEW)
  systemStartChangePreview(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSystemStartChangePreview(req as never, res as never);
  }

  /** GET /accounting/chart (getChart). It makes the Company's Chart of Accounts when there is none, and may start the background posting of waiting records. */
  @Get(ACCOUNTING_READ_ROUTES.CHART)
  chart(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getChart(req as never, res as never);
  }

  /** GET /accounting/tenant-balances (getTenantBalances). */
  @Get(ACCOUNTING_READ_ROUTES.TENANT_BALANCES)
  tenantBalances(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getTenantBalances(req as never, res as never);
  }

  /** GET /accounting/tenant-receivable (getTenantReceivable). */
  @Get(ACCOUNTING_READ_ROUTES.TENANT_RECEIVABLE)
  tenantReceivable(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getTenantReceivable(req as never, res as never);
  }

  /** GET /accounting/split-problems (getSplitProblems). */
  @Get(ACCOUNTING_READ_ROUTES.SPLIT_PROBLEMS)
  splitProblems(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getSplitProblems(req as never, res as never);
  }

  /** GET /accounting/ledger-accounts (getLedgerAccounts). It reads the chart, so it makes one when there is none. */
  @Get(ACCOUNTING_READ_ROUTES.LEDGER_ACCOUNTS)
  ledgerAccounts(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getLedgerAccounts(req as never, res as never);
  }

  /** GET /accounting/ledger-accounts/:ledgerAccountId/history (getLedgerAccountHistoryHandler). */
  @Get(ACCOUNTING_READ_ROUTES.LEDGER_ACCOUNT_HISTORY)
  ledgerAccountHistory(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getLedgerAccountHistoryHandler(req as never, res as never);
  }

  /** GET /accounting/journal-entries/:entryId (getJournalEntry). */
  @Get(ACCOUNTING_READ_ROUTES.JOURNAL_ENTRY)
  journalEntry(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getJournalEntry(req as never, res as never);
  }

  /** GET /accounting/manual-journals (getManualJournals). */
  @Get(ACCOUNTING_READ_ROUTES.MANUAL_JOURNALS)
  manualJournals(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getManualJournals(req as never, res as never);
  }

  /** GET /accounting/opening-balances (getOpeningBalancesHandler). It prepares the draft, so it may write. */
  @Get(ACCOUNTING_READ_ROUTES.OPENING_BALANCES)
  openingBalances(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getOpeningBalancesHandler(req as never, res as never);
  }

  /** GET /accounting/reports/balance-sheet (getBalanceSheet). */
  @Get(ACCOUNTING_READ_ROUTES.BALANCE_SHEET)
  balanceSheet(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getBalanceSheet(req as never, res as never);
  }

  /** GET /accounting/reports/profit-and-loss (getProfitAndLoss). */
  @Get(ACCOUNTING_READ_ROUTES.PROFIT_AND_LOSS)
  profitAndLoss(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getProfitAndLoss(req as never, res as never);
  }

  /** GET /accounting/reports/expenses (getExpensesBreakdown). */
  @Get(ACCOUNTING_READ_ROUTES.EXPENSES_BREAKDOWN)
  expensesBreakdown(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getExpensesBreakdown(req as never, res as never);
  }

  /** GET /accounting/reports/trial-balance (getTrialBalance). */
  @Get(ACCOUNTING_READ_ROUTES.TRIAL_BALANCE)
  trialBalance(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getTrialBalance(req as never, res as never);
  }

  /** GET /accounting/reports/health-check (getHealthCheck). */
  @Get(ACCOUNTING_READ_ROUTES.HEALTH_CHECK)
  healthCheck(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getHealthCheck(req as never, res as never);
  }
}
