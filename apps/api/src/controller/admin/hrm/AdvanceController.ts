import { COMPANY_BOOK } from "@/services/books/books.service"; // brief 9 AS (R6-E-1)
import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { advanceCreateSchema } from "@/validation/admin/hrm/HrmValidation";
import { SalaryAdvanceStatus } from "@prisma/client";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import {
  cancelSalaryAdvance,
  disburseSalaryAdvance,
  PayrollMoneyConflict,
} from "@/services/hrm/payroll-money.service";
import type { AuthRequest } from "@/types/authTypes";

const advanceInclude = {
  employee: {
    select: { id: true, fullName: true, employeeCode: true, email: true },
  },
  account: { select: { id: true, name: true, code: true } },
} as const;

export const listAdvances = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const rows = await prisma.salaryAdvance.findMany({
      where: { companyId, isDeleted: false },
      include: advanceInclude,
      orderBy: { requestDate: "desc" },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing advances:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to list advances" });
  }
};

export const getAdvanceById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const row = await prisma.salaryAdvance.findFirst({
      where: { id: req.params.advanceId, companyId, isDeleted: false },
      include: advanceInclude,
    });
    if (!row) {
      return res
        .status(404)
        .json({ success: false, error: "Advance not found" });
    }

    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    logger.error("Error fetching advance:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch advance" });
  }
};

export const createAdvance = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = advanceCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const [employee, account] = await Promise.all([
      prisma.employee.findFirst({
        where: {
          id: parsed.data.employeeId,
          companyId,
          isDeleted: false,
          isActive: true,
        },
      }),
      prisma.account.findFirst({
        where: {
          id: parsed.data.accountId,
          companyId,
          isDeleted: false,
          isActive: true,
          ...COMPANY_BOOK, // brief 9 AS (R6-E-1): never an association's money Account
        },
      }),
    ]);

    if (!employee) {
      return res
        .status(404)
        .json({ success: false, error: "Staff member not found" });
    }
    if (!account) {
      return res
        .status(404)
        .json({ success: false, error: "Pay-from Cash & Bank Account not found" });
    }

    // The advance is paid out now: record it and debit the Cash & Bank Account
    // together (refused if the account cannot cover it).
    const created = await withCashAndBankTransaction(async (tx) => {
      const advance = await tx.salaryAdvance.create({
        data: {
          companyId,
          employeeId: parsed.data.employeeId,
          accountId: parsed.data.accountId,
          amount: parsed.data.amount,
          remainingBalance: parsed.data.amount,
          requestDate: parsed.data.requestDate,
          repaymentType: parsed.data.repaymentType,
          reason: parsed.data.reason,
          status: SalaryAdvanceStatus.APPROVED,
        },
        include: advanceInclude,
      });

      // Cash out (refused if the account cannot cover it) + Salary Advances posted.
      await disburseSalaryAdvance(tx, {
        companyId,
        advance,
        staffName: employee.fullName,
        recordedById: (req as AuthRequest).user?.id,
      });

      return advance;
    });

    return res
      .status(201)
      .json({ success: true, data: created, message: "Advance requested" });
  } catch (error) {
    const ruleError = cashAndBankRuleMessage(error);
    if (ruleError) return res.status(400).json({ success: false, error: ruleError });
    logger.error("Error creating advance:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to create advance" });
  }
};

export const deleteAdvance = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.salaryAdvance.findFirst({
      where: { id: req.params.advanceId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Advance not found" });
    }

    // Unrecovered part back to cash (legacy advances that never moved cash give
    // nothing back), CANCELLED, and the return posted against Salary Advances.
    await withCashAndBankTransaction((tx) =>
      cancelSalaryAdvance(tx, {
        companyId,
        advance: existing,
        recordedById: (req as AuthRequest).user?.id,
      }),
    );

    return res.status(200).json({ success: true, message: "Advance cancelled" });
  } catch (error) {
    if (error instanceof PayrollMoneyConflict) {
      return res.status(error.statusCode).json({ success: false, error: error.message });
    }
    logger.error("Error deleting advance:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to cancel advance" });
  }
};
