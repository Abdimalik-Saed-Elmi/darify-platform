import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  accountCreateSchema,
  accountOpeningBalanceSchema,
  accountUpdateSchema,
  bankDepositCreateSchema,
  paymentMethodCreateSchema,
  paymentMethodUpdateSchema,
} from "@/validation/admin/financial/FinancialValidation";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import type { AuthRequest } from "@/types/authTypes";
import { CASH_AND_BANK_BOOKS, type CashAndBankBooks } from "../application/cash-and-bank-books";
import {
  ACCOUNT_BY_ID_ROUTES,
  ACCOUNT_OPENING_BALANCE_ROUTES,
  ACCOUNTS_ROUTES,
  BANK_DEPOSIT_BY_ID_ROUTES,
  BANK_DEPOSITS_ROUTES,
  PAYMENT_METHOD_BY_ID_ROUTES,
  PAYMENT_METHODS_ROUTES,
} from "./cash-and-bank.routes";

const both = (r: { admin: string; manager: string }) => [r.admin, r.manager];

/** A broken Cash & Bank or books rule -> its message (respond 400). BankDepositController.ts's `ruleMessage`, unchanged. */
const transferRuleMessage = (err: unknown): string | null =>
  cashAndBankRuleMessage(err) ??
  ((err as { statusCode?: number; message?: string })?.statusCode === 400
    ? (err as Error).message
    : null);

/**
 * THE CASH & BANK CORE ON NESTJS (issue #205, P3 M01): /financial/accounts, /financial/payment-methods and
 * /financial/bank-deposits, on the admin and the manager mount. In front of each route the composition root
 * (src/routes/nest/binders/cash-and-bank.ts) runs the legacy chain exactly as Express ran it - helmet, CORS, morgan,
 * the SAME rate limiter instance, the body parsers, cookie-parser, sanitizeAll, apiLogger, the upload error
 * middleware, then the mount's guards (admin: authenticate, requireWritableCompany, authorize(ADMIN); manager:
 * authenticate, requireWritableCompany, checkRole([MANAGER]), requireManagerScope) - so each handler starts where its
 * Express handler started (AccountController.ts, PaymentMethodController.ts, BankDepositController.ts at the pinned
 * ref, deleted here) and answers what it answered, in the same order of checks:
 *
 *   no company on the request           -> getCompanyIdOrRespond's answer, as before
 *   the request schema refuses          -> 400 { success:false, error: <zod fieldErrors> }
 *   not found / not visible             -> 404 { success:false, error: "<what> not found" }
 *   a code already taken                -> 409 { success:false, error }
 *   a Cash & Bank or books rule         -> 400 { success:false, error: <the rule's message> }
 *   an association's account (delete)   -> 400 { success:false, error, code: ASSOCIATION_ACCOUNT_NOT_DELETABLE }
 *   written                             -> 201 / 200 { success:true, data?, message }
 *   anything else                       -> 500 { success:false, error: <the handler's words> }, logged as before.
 *
 * Every write goes through CashAndBankBooks (the books' own services, wrapped, never rewritten); no AuditLog row is
 * written, as none was.
 */
@Controller()
export class CashAndBankController {
  constructor(@Inject(CASH_AND_BANK_BOOKS) private readonly books: CashAndBankBooks) {}

  // ================================================================================================ accounts
  @Get(both(ACCOUNTS_ROUTES))
  async listAccounts(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const includeInactive = req.query.includeInactive === "true";
      const rows = await this.books.listAccounts(companyId, includeInactive);

      return res.status(200).json({ success: true, data: rows });
    } catch (error) {
      logger.error("Error listing accounts:", error);
      return res.status(500).json({ success: false, error: "Failed to list accounts" });
    }
  }

  @Get(both(ACCOUNT_BY_ID_ROUTES))
  async getAccountById(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const row = await this.books.accountWithMovements(companyId, req.params.accountId);

      // brief 9 SW: a Module's Book's account answers only while the Company may read that Module
      if (row && !(await this.books.accountVisible(companyId, req.params.accountId, "read"))) {
        return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
      }
      if (!row) {
        return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
      }

      return res.status(200).json({ success: true, data: row });
    } catch (error) {
      logger.error("Error fetching account:", error);
      return res.status(500).json({ success: false, error: "Failed to fetch account" });
    }
  }

  @Post(both(ACCOUNTS_ROUTES))
  async createAccount(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = accountCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.flatten().fieldErrors,
        });
      }

      if (await this.books.codeTaken(companyId, parsed.data.code)) {
        return res.status(409).json({
          success: false,
          error: "A Cash & Bank Account with this code already exists",
        });
      }

      const created = await this.books.openAccount(companyId, parsed.data, (req as AuthRequest).user?.id);

      return res.status(201).json({
        success: true,
        data: created,
        message: "Cash & Bank Account created",
      });
    } catch (error) {
      const ruleError = cashAndBankRuleMessage(error);
      if (ruleError) return res.status(400).json({ success: false, error: ruleError });
      logger.error("Error creating account:", error);
      return res.status(500).json({ success: false, error: "Failed to create account" });
    }
  }

  @Put(both(ACCOUNT_BY_ID_ROUTES))
  async updateAccount(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = accountUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.flatten().fieldErrors,
        });
      }

      const existing = await this.books.liveAccount(companyId, req.params.accountId);
      // brief 9 SW: a Module's Book's account answers only while the Company may write that Module
      if (existing && !(await this.books.accountVisible(companyId, req.params.accountId, "write"))) {
        return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
      }
      if (!existing) {
        return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
      }

      if (await this.books.codeTaken(companyId, parsed.data.code, existing.id)) {
        return res.status(409).json({
          success: false,
          error: "A Cash & Bank Account with this code already exists",
        });
      }

      const updated = await this.books.editAccount(existing.id, parsed.data);

      return res.status(200).json({
        success: true,
        data: updated,
        message: "Cash & Bank Account updated",
      });
    } catch (error) {
      logger.error("Error updating account:", error);
      return res.status(500).json({ success: false, error: "Failed to update account" });
    }
  }

  /**
   * POST /accounts/:accountId/opening-balance - set the Opening Balance and opening date of an account created before
   * Opening Balances existed (once). History is kept; the Opening Balance becomes its first statement line.
   */
  @Post(both(ACCOUNT_OPENING_BALANCE_ROUTES))
  async setAccountOpeningBalance(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = accountOpeningBalanceSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.flatten().fieldErrors,
        });
      }

      const existing = await this.books.liveAccount(companyId, req.params.accountId);
      // brief 9 SW: a Module's Book's account answers only while the Company may write that Module
      if (existing && !(await this.books.accountVisible(companyId, req.params.accountId, "write"))) {
        return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
      }
      if (!existing) {
        return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
      }

      const updated = await this.books.setOpeningBalance(companyId, existing.id, parsed.data, (req as AuthRequest).user?.id);

      return res.status(200).json({
        success: true,
        data: updated,
        message: "Opening Balance set",
      });
    } catch (error) {
      const ruleError = cashAndBankRuleMessage(error);
      if (ruleError) return res.status(400).json({ success: false, error: ruleError });
      logger.error("Error setting account opening balance:", error);
      return res
        .status(500)
        .json({ success: false, error: "Failed to set Opening Balance" });
    }
  }

  @Delete(both(ACCOUNT_BY_ID_ROUTES))
  async deleteAccount(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const existing = await this.books.liveAccount(companyId, req.params.accountId);
      // brief 9 SW: a Module's Book's account answers only while the Company may write that Module
      if (existing && !(await this.books.accountVisible(companyId, req.params.accountId, "write"))) {
        return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
      }
      if (!existing) {
        return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
      }

      // brief 16 P3-B (ledger review F1): an association's account is never deleted. Deleted, it can take no posting
      // at all: a mistaken levy payment in it could not be cancelled, no later levy could be run or paid, and the
      // association's money would sit on a record nothing can reach.
      if (await this.books.accountBookRef(companyId, existing.id)) {
        return res.status(400).json({
          success: false,
          error: `${existing.name} is an association's account; it cannot be deleted`,
          code: "ASSOCIATION_ACCOUNT_NOT_DELETABLE",
        });
      }

      await this.books.retireAccount(existing.id);

      return res.status(200).json({ success: true, message: "Cash & Bank Account deleted" });
    } catch (error) {
      logger.error("Error deleting account:", error);
      return res.status(500).json({ success: false, error: "Failed to delete account" });
    }
  }

  // ================================================================================================ payment methods
  @Get(both(PAYMENT_METHODS_ROUTES))
  async listPaymentMethods(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const includeInactive = req.query.includeInactive === "true";
      const rows = await this.books.listPaymentMethods(companyId, includeInactive);

      return res.status(200).json({ success: true, data: rows });
    } catch (error) {
      logger.error("Error listing payment methods:", error);
      return res
        .status(500)
        .json({ success: false, error: "Failed to list payment methods" });
    }
  }

  @Post(both(PAYMENT_METHODS_ROUTES))
  async createPaymentMethod(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = paymentMethodCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.flatten().fieldErrors,
        });
      }

      const created = await this.books.createPaymentMethod(companyId, parsed.data);

      return res.status(201).json({
        success: true,
        data: created,
        message: "Payment method created",
      });
    } catch (error) {
      logger.error("Error creating payment method:", error);
      return res
        .status(500)
        .json({ success: false, error: "Failed to create payment method" });
    }
  }

  @Put(both(PAYMENT_METHOD_BY_ID_ROUTES))
  async updatePaymentMethod(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = paymentMethodUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.flatten().fieldErrors,
        });
      }

      const existing = await this.books.livePaymentMethod(companyId, req.params.methodId);
      if (!existing) {
        return res
          .status(404)
          .json({ success: false, error: "Payment method not found" });
      }

      const updated = await this.books.updatePaymentMethod(existing.id, parsed.data);

      return res.status(200).json({
        success: true,
        data: updated,
        message: "Payment method updated",
      });
    } catch (error) {
      logger.error("Error updating payment method:", error);
      return res
        .status(500)
        .json({ success: false, error: "Failed to update payment method" });
    }
  }

  @Delete(both(PAYMENT_METHOD_BY_ID_ROUTES))
  async deletePaymentMethod(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const existing = await this.books.livePaymentMethod(companyId, req.params.methodId);
      if (!existing) {
        return res
          .status(404)
          .json({ success: false, error: "Payment method not found" });
      }

      await this.books.retirePaymentMethod(existing.id);

      return res.status(200).json({ success: true, message: "Payment method deleted" });
    } catch (error) {
      logger.error("Error deleting payment method:", error);
      return res
        .status(500)
        .json({ success: false, error: "Failed to delete payment method" });
    }
  }

  // ================================================================================================ Transfers
  @Get(both(BANK_DEPOSITS_ROUTES))
  async listBankDeposits(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const rows = await this.books.listTransfers(companyId);

      return res.status(200).json({ success: true, data: rows });
    } catch (error) {
      logger.error("Error listing bank deposits:", error);
      return res
        .status(500)
        .json({ success: false, error: "Failed to list bank deposits" });
    }
  }

  @Post(both(BANK_DEPOSITS_ROUTES))
  async createBankDeposit(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = bankDepositCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.flatten().fieldErrors,
        });
      }

      const body = parsed.data;
      if (body.fromAccountId && body.fromAccountId === body.toAccountId) {
        return res.status(400).json({
          success: false,
          error: "A Transfer needs two different Cash & Bank Accounts",
        });
      }

      const toAccount = await this.books.transferAccount(companyId, body.toAccountId);
      if (!toAccount) {
        return res.status(400).json({ success: false, error: "Destination Cash & Bank Account not found" });
      }

      if (body.fromAccountId) {
        const fromAccount = await this.books.transferAccount(companyId, body.fromAccountId);
        if (!fromAccount) {
          return res
            .status(400)
            .json({ success: false, error: "Source Cash & Bank Account not found" });
        }
      }

      const created = await this.books.recordTransfer(companyId, body, (req as AuthRequest).user?.id);

      return res.status(201).json({
        success: true,
        data: created,
        message: "Transfer recorded",
      });
    } catch (error) {
      const ruleError = transferRuleMessage(error);
      if (ruleError) return res.status(400).json({ success: false, error: ruleError });
      logger.error("Error creating bank deposit:", error);
      return res
        .status(500)
        .json({ success: false, error: "Failed to create bank deposit" });
    }
  }

  @Delete(both(BANK_DEPOSIT_BY_ID_ROUTES))
  async deleteBankDeposit(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const existing = await this.books.liveTransfer(companyId, req.params.depositId);
      if (!existing) {
        return res.status(404).json({ success: false, error: "Transfer not found" });
      }

      // #211: a concurrent DELETE that retired it first leaves this one nothing to undo - the sequential answer.
      if (!(await this.books.undoTransfer(companyId, existing, (req as AuthRequest).user?.id))) {
        return res.status(404).json({ success: false, error: "Transfer not found" });
      }

      return res.status(200).json({ success: true, message: "Transfer deleted" });
    } catch (error) {
      const ruleError = transferRuleMessage(error);
      if (ruleError) return res.status(400).json({ success: false, error: ruleError });
      logger.error("Error deleting bank deposit:", error);
      return res
        .status(500)
        .json({ success: false, error: "Failed to delete bank deposit" });
    }
  }
}
