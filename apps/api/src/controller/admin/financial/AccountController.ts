import { COMPANY_BOOK } from "@/services/books/books.service"; // brief 9 AS (R6-E-1)
import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  accountCreateSchema,
  accountOpeningBalanceSchema,
  accountUpdateSchema,
} from "@/validation/admin/financial/FinancialValidation";
import {
  postOpeningBalance,
  withCashAndBankTransaction,
} from "@/services/financial/cash-and-bank-posting.service";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import { postCashAndBankOpening } from "@/services/books/event-postings.service";
import type { AuthRequest } from "@/types/authTypes";
// ----- brief 9 SW -----
import { cashAndBankAccountVisible } from "@/services/books/book-access";
// ----- end brief 9 SW -----
import {
  hasDuplicateCompanyCode,
  withOptionalCode,
} from "@/utils/validators";

export const listAccounts = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const includeInactive = req.query.includeInactive === "true";
    const rows = await prisma.account.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...COMPANY_BOOK, // brief 9 AS (R6-E-1): never an association's money Account
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing accounts:", error);
    return res.status(500).json({ success: false, error: "Failed to list accounts" });
  }
};

export const getAccountById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const row = await prisma.account.findFirst({
      where: { id: req.params.accountId, companyId, isDeleted: false },
      include: {
        transactions: {
          orderBy: { createdAt: "desc" },
          take: 50,
        },
      },
    });

    // ----- brief 9 SW ----- a Module's Book's account answers only while the Company may read that Module
    if (row && !(await cashAndBankAccountVisible(companyId, req.params.accountId, "read"))) {
      return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
    }
    // ----- end brief 9 SW -----
    if (!row) {
      return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
    }

    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    logger.error("Error fetching account:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch account" });
  }
};

export const createAccount = async (req: Request, res: Response) => {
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

    const { openingBalance, openingDate, ...details } = parsed.data;
    const data = withOptionalCode(details);
    if (await hasDuplicateCompanyCode(prisma.account, companyId, data.code)) {
      return res.status(409).json({
        success: false,
        error: "A Cash & Bank Account with this code already exists",
      });
    }

    // The account starts from its Opening Balance: the first line of its statement.
    const created = await withCashAndBankTransaction(async (tx) => {
      const account = await tx.account.create({
        data: { companyId, ...data },
      });
      const opened = await postOpeningBalance(tx, {
        companyId,
        accountId: account.id,
        openingBalance,
        openingDate,
      });
      // Its own Ledger Account, and the Opening Balance into the books when on/after the Books Start Date.
      await postCashAndBankOpening(tx, {
        companyId,
        accountId: account.id,
        accountName: account.name,
        amount: opened.balance,
        openingDate,
        recordedById: (req as AuthRequest).user?.id,
      });
      return tx.account.findUniqueOrThrow({ where: { id: account.id } });
    });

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
};

export const updateAccount = async (req: Request, res: Response) => {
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

    const existing = await prisma.account.findFirst({
      where: { id: req.params.accountId, companyId, isDeleted: false },
    });
    // ----- brief 9 SW ----- a Module's Book's account answers only while the Company may write that Module
    if (existing && !(await cashAndBankAccountVisible(companyId, req.params.accountId, "write"))) {
      return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
    }
    // ----- end brief 9 SW -----
    if (!existing) {
      return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
    }

    const data = withOptionalCode(parsed.data);
    if (
      await hasDuplicateCompanyCode(
        prisma.account,
        companyId,
        data.code,
        existing.id,
      )
    ) {
      return res.status(409).json({
        success: false,
        error: "A Cash & Bank Account with this code already exists",
      });
    }

    const updated = await prisma.account.update({
      where: { id: existing.id },
      data,
    });

    return res.status(200).json({
      success: true,
      data: updated,
      message: "Cash & Bank Account updated",
    });
  } catch (error) {
    logger.error("Error updating account:", error);
    return res.status(500).json({ success: false, error: "Failed to update account" });
  }
};

/**
 * POST /accounts/:accountId/opening-balance — set the Opening Balance and opening
 * date of an account created before Opening Balances existed (once). History
 * is kept; the Opening Balance becomes its first statement line.
 */
export const setAccountOpeningBalance = async (req: Request, res: Response) => {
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

    const existing = await prisma.account.findFirst({
      where: { id: req.params.accountId, companyId, isDeleted: false },
      select: { id: true },
    });
    // ----- brief 9 SW ----- a Module's Book's account answers only while the Company may write that Module
    if (existing && !(await cashAndBankAccountVisible(companyId, req.params.accountId, "write"))) {
      return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
    }
    // ----- end brief 9 SW -----
    if (!existing) {
      return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
    }

    const updated = await withCashAndBankTransaction(async (tx) => {
      const before = await tx.account.findUniqueOrThrow({ where: { id: existing.id } });
      const opened = await postOpeningBalance(tx, {
        companyId,
        accountId: existing.id,
        openingBalance: parsed.data.openingBalance,
        openingDate: parsed.data.openingDate,
      });
      await postCashAndBankOpening(tx, {
        companyId,
        accountId: existing.id,
        accountName: before.name,
        amount: opened.balance - before.balance,
        openingDate: parsed.data.openingDate,
        recordedById: (req as AuthRequest).user?.id,
      });
      return tx.account.findUniqueOrThrow({ where: { id: existing.id } });
    });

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
};

export const deleteAccount = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.account.findFirst({
      where: { id: req.params.accountId, companyId, isDeleted: false },
    });
    // ----- brief 9 SW ----- a Module's Book's account answers only while the Company may write that Module
    if (existing && !(await cashAndBankAccountVisible(companyId, req.params.accountId, "write"))) {
      return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
    }
    // ----- end brief 9 SW -----
    if (!existing) {
      return res.status(404).json({ success: false, error: "Cash & Bank Account not found" });
    }

    // ----- brief 16 P3-B (ledger review F1) -----
    // An association's account is never deleted. Deleted, it can take no posting at all: a mistaken levy
    // payment in it could not be cancelled, no later levy could be run or paid, and the association's money
    // would sit on a record nothing can reach. `bookRef` is hidden from whole-row reads, so it is read by name.
    const book = await prisma.account.findFirst({
      where: { id: existing.id, companyId },
      select: { bookRef: true },
    });
    if (book?.bookRef) {
      return res.status(400).json({
        success: false,
        error: `${existing.name} is an association's account; it cannot be deleted`,
        code: "ASSOCIATION_ACCOUNT_NOT_DELETABLE",
      });
    }
    // ----- end brief 16 P3-B -----

    await prisma.account.update({
      where: { id: existing.id },
      data: { isDeleted: true, isActive: false },
    });

    return res.status(200).json({ success: true, message: "Cash & Bank Account deleted" });
  } catch (error) {
    logger.error("Error deleting account:", error);
    return res.status(500).json({ success: false, error: "Failed to delete account" });
  }
};
