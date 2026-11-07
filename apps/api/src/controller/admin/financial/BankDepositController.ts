import { COMPANY_BOOK } from "@/services/books/books.service"; // brief 9 AS (R6-E-1)
import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import { postTransfer, undoTransfer } from "@/services/books/event-postings.service";
import type { AuthRequest } from "@/types/authTypes";

/** A broken Cash & Bank or books rule → its message (respond 400). */
const ruleMessage = (err: unknown): string | null =>
  cashAndBankRuleMessage(err) ??
  ((err as { statusCode?: number; message?: string })?.statusCode === 400
    ? (err as Error).message
    : null);
import {
  bankDepositCreateSchema,
  bankDepositUpdateSchema,
} from "@/validation/admin/financial/FinancialValidation";

export const listBankDeposits = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const rows = await prisma.bankDeposit.findMany({
      where: { companyId, isDeleted: false },
      orderBy: { depositedAt: "desc" },
      include: {
        fromAccount: { select: { id: true, name: true } },
        toAccount: { select: { id: true, name: true } },
      },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing bank deposits:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to list bank deposits" });
  }
};

export const createBankDeposit = async (req: Request, res: Response) => {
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

    const toAccount = await prisma.account.findFirst({
      where: { id: body.toAccountId, companyId, isDeleted: false, isActive: true, ...COMPANY_BOOK }, // brief 9 AS (R6-E-1): never an association's money Account
    });
    if (!toAccount) {
      return res.status(400).json({ success: false, error: "Destination Cash & Bank Account not found" });
    }

    if (body.fromAccountId) {
      const fromAccount = await prisma.account.findFirst({
        where: {
          id: body.fromAccountId,
          companyId,
          isDeleted: false,
          isActive: true,
          ...COMPANY_BOOK, // brief 9 AS (R6-E-1): never an association's money Account
        },
      });
      if (!fromAccount) {
        return res
          .status(400)
          .json({ success: false, error: "Source Cash & Bank Account not found" });
      }
    }

    const created = await withCashAndBankTransaction(async (tx) => {
      const transfer = await tx.bankDeposit.create({
        data: {
          companyId,
          amount: body.amount,
          depositedAt: body.depositedAt,
          fromAccountId: body.fromAccountId,
          toAccountId: body.toAccountId,
          referenceNumber: body.referenceNumber,
          notes: body.notes,
        },
        include: {
          fromAccount: { select: { id: true, name: true } },
          toAccount: { select: { id: true, name: true } },
        },
      });

      // Both Cash & Bank Accounts move and the Journal Entry posts, together.
      await postTransfer(tx, {
        companyId,
        transfer,
        recordedById: (req as AuthRequest).user?.id,
      });

      return transfer;
    });

    return res.status(201).json({
      success: true,
      data: created,
      message: "Transfer recorded",
    });
  } catch (error) {
    const ruleError = ruleMessage(error);
    if (ruleError) return res.status(400).json({ success: false, error: ruleError });
    logger.error("Error creating bank deposit:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to create bank deposit" });
  }
};

export const deleteBankDeposit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.bankDeposit.findFirst({
      where: { id: req.params.depositId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res.status(404).json({ success: false, error: "Transfer not found" });
    }

    // Undo the Transfer on both Cash & Bank Accounts, then retire it.
    // Reverse both Cash & Bank Accounts and the Journal Entry, then retire it.
    await withCashAndBankTransaction((tx) =>
      undoTransfer(tx, {
        companyId,
        transfer: existing,
        recordedById: (req as AuthRequest).user?.id,
      }),
    );

    return res.status(200).json({ success: true, message: "Transfer deleted" });
  } catch (error) {
    const ruleError = ruleMessage(error);
    if (ruleError) return res.status(400).json({ success: false, error: ruleError });
    logger.error("Error deleting bank deposit:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to delete bank deposit" });
  }
};
