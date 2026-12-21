import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import { withAddedCompanyId } from "@/lib/added-company-id";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  payrollCreateSchema,
  payrollLineUpdateSchema,
  payrollUpdateSchema,
  paySalarySchema,
  bulkProcessPayrollSchema,
  bulkPaySalarySchema,
} from "@/validation/admin/hrm/HrmValidation";
import { PayrollLineStatus, PayrollStatus } from "@prisma/client";
import {
  computePayrollLine,
  findActiveSalaryStructure,
  getLumpSumAdvanceDeduction,
  recomputeLineFromParts,
} from "@/services/hrm/payroll.service";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import {
  LINE_PROCESSED_ALREADY,
  PayrollMoneyConflict,
  paySalaryLine,
  processPayrollLineMoney,
} from "@/services/hrm/payroll-money.service";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import { companyCurrency } from "@/services/company-currency";
import { formatMoney } from "@/utils/money";
import type { AuthRequest } from "@/types/authTypes";

const payrollInclude = {
  lines: {
    include: {
      employee: {
        select: { id: true, fullName: true, employeeCode: true, email: true },
      },
      payslip: { select: { id: true } },
    },
  },
} as const;

const payrollLineInclude = {
  employee: {
    select: { id: true, fullName: true, employeeCode: true, email: true },
  },
  payroll: true,
  payslip: { select: { id: true } },
  account: { select: { id: true, name: true, code: true, type: true } },
} as const;

async function syncPayrollStatus(payrollId: string): Promise<void> {
  const lines = await prisma.payrollLine.findMany({
    where: { payrollId },
    include: { payslip: { select: { id: true } } },
  });
  if (!lines.length) return;

  const statuses = lines.map((line) => getEffectiveLineStatus(line));

  let status: PayrollStatus;
  if (statuses.every((s) => s === PayrollLineStatus.PAID)) {
    status = PayrollStatus.PAID;
  } else if (statuses.every((s) => s !== PayrollLineStatus.DRAFT)) {
    status = PayrollStatus.PROCESSED;
  } else if (statuses.some((s) => s !== PayrollLineStatus.DRAFT)) {
    status = PayrollStatus.PROCESSED;
  } else {
    status = PayrollStatus.DRAFT;
  }

  await prisma.payroll.update({
    where: { id: payrollId },
    data: { status },
  });
}

/** What a refused line of a batch is told: the rule's own words, never a database message. */
function lineFailureReason(err: unknown, fallback: string): string {
  if (err instanceof PayrollMoneyConflict) return err.message;
  return cashAndBankRuleMessage(err) ?? fallback;
}

export const LINE_NOT_DRAFT = "This payroll line is no longer a draft. Nothing was changed.";

/** A draft line, still of a live payroll: the condition every write of a draft line carries, so a line processed meanwhile is not changed. */
const draftLine = (lineId: string) => ({ id: lineId, status: PayrollLineStatus.DRAFT, payroll: { isDeleted: false } });

/** A second payroll of one month, made at the same moment as the first: the database's unique key refused it. */
function isDuplicateKey(err: unknown): boolean {
  return !!err && typeof err === "object" && (err as { code?: unknown }).code === "P2002";
}

function getEffectiveLineStatus(line: {
  status: PayrollLineStatus;
  payslip?: { id: string } | null;
}): PayrollLineStatus {
  if (line.status === PayrollLineStatus.PAID) return PayrollLineStatus.PAID;
  if (line.status === PayrollLineStatus.PROCESSED || line.payslip) {
    return PayrollLineStatus.PROCESSED;
  }
  return PayrollLineStatus.DRAFT;
}

function isLineEditable(line: {
  status: PayrollLineStatus;
  payslip?: { id: string } | null;
}): boolean {
  return getEffectiveLineStatus(line) === PayrollLineStatus.DRAFT;
}

const payslipInclude = {
  employee: {
    select: {
      id: true,
      fullName: true,
      employeeCode: true,
      email: true,
      designation: { select: { name: true } },
    },
  },
  payroll: {
    select: {
      id: true,
      year: true,
      month: true,
      payDate: true,
      periodStart: true,
      periodEnd: true,
    },
  },
  payrollLine: true,
} as const;

export const listPayrolls = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const rows = await prisma.payroll.findMany({
      where: { companyId, isDeleted: false },
      include: {
        _count: { select: { lines: true, payslips: true } },
      },
      orderBy: [{ year: "desc" }, { month: "desc" }],
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing payrolls:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to list payrolls" });
  }
};

export const getPayrollById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const row = await prisma.payroll.findFirst({
      where: { id: req.params.payrollId, companyId, isDeleted: false },
      include: payrollInclude,
    });
    if (!row) {
      return res
        .status(404)
        .json({ success: false, error: "Payroll not found" });
    }

    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    logger.error("Error fetching payroll:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch payroll" });
  }
};

export const createPayroll = async (req: Request, res: Response) => {
  let month: string | null = null;
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = payrollCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    month = `${parsed.data.year}-${String(parsed.data.month).padStart(2, "0")}`;
    const duplicate = await prisma.payroll.findFirst({
      where: {
        companyId,
        year: parsed.data.year,
        month: parsed.data.month,
        isDeleted: false,
      },
    });
    if (duplicate) {
      return res.status(409).json({
        success: false,
        error: `Payroll for ${parsed.data.year}-${String(parsed.data.month).padStart(2, "0")} already exists`,
      });
    }

    const employees = await prisma.employee.findMany({
      where: {
        id: { in: parsed.data.employeeIds },
        companyId,
        isDeleted: false,
        isActive: true,
      },
    });

    if (employees.length !== parsed.data.employeeIds.length) {
      return res.status(400).json({
        success: false,
        error: "One or more selected staff members were not found",
      });
    }

    const missingStructures: string[] = [];
    const lineData: Awaited<ReturnType<typeof computePayrollLine>>[] = [];

    for (const employeeId of parsed.data.employeeIds) {
      const structure = await findActiveSalaryStructure(
        companyId,
        employeeId,
        parsed.data.periodStart,
        parsed.data.periodEnd,
      );
      if (!structure) {
        const emp = employees.find((e) => e.id === employeeId);
        missingStructures.push(emp?.fullName ?? employeeId);
        continue;
      }

      const { amount: advanceDeduction } = await getLumpSumAdvanceDeduction(
        companyId,
        employeeId,
      );

      lineData.push(computePayrollLine(structure, advanceDeduction));
    }

    if (missingStructures.length) {
      return res.status(400).json({
        success: false,
        error: `No active salary structure for period: ${missingStructures.join(", ")}`,
      });
    }

    const payroll = await prisma.$transaction(async (tx) => {
      const created = await tx.payroll.create({
        data: {
          companyId,
          year: parsed.data.year,
          month: parsed.data.month,
          payDate: parsed.data.payDate,
          periodStart: parsed.data.periodStart,
          periodEnd: parsed.data.periodEnd,
          status: PayrollStatus.DRAFT,
        },
      });

      for (const line of lineData) {
        await tx.payrollLine.create({
          data: withAddedCompanyId(
            {
              payrollId: created.id,
              employeeId: line.employeeId,
              salaryStructureId: line.salaryStructureId,
              basicSalary: line.basicSalary,
              grossSalary: line.grossSalary,
              totalAllowances: line.totalAllowances,
              totalDeductions: line.totalDeductions,
              advanceDeduction: line.advanceDeduction,
              netSalary: line.netSalary,
              allowanceBreakdown: line.allowanceBreakdown,
              deductionBreakdown: line.deductionBreakdown,
            },
            companyId,
          ),
        });
      }

      return created;
    });

    const full = await prisma.payroll.findUnique({
      where: { id: payroll.id },
      include: payrollInclude,
    });

    return res.status(201).json({
      success: true,
      data: full,
      message: "Payroll draft created",
    });
  } catch (error) {
    if (isDuplicateKey(error) && month) {
      return res.status(409).json({ success: false, error: `Payroll for ${month} already exists` });
    }
    logger.error("Error creating payroll:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to generate payroll" });
  }
};

export const getPayrollLineById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const row = await prisma.payrollLine.findFirst({
      where: {
        id: req.params.lineId,
        payrollId: req.params.payrollId,
        payroll: { companyId, isDeleted: false },
      },
      include: payrollLineInclude,
    });
    if (!row) {
      return res
        .status(404)
        .json({ success: false, error: "Payroll line not found" });
    }

    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    logger.error("Error fetching payroll line:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch payroll line" });
  }
};

export const recalculatePayrollLine = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.payrollLine.findFirst({
      where: {
        id: req.params.lineId,
        payrollId: req.params.payrollId,
        payroll: { companyId, isDeleted: false },
      },
      include: { payroll: true, payslip: true },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Payroll line not found" });
    }
    if (!isLineEditable(existing)) {
      return res.status(400).json({
        success: false,
        error: "Only draft payroll lines can be recalculated",
      });
    }

    const structure = await findActiveSalaryStructure(
      companyId,
      existing.employeeId,
      existing.payroll.periodStart,
      existing.payroll.periodEnd,
    );
    if (!structure) {
      return res.status(400).json({
        success: false,
        error: "No active salary structure for this pay period",
      });
    }

    const { amount: advanceDeduction } = await getLumpSumAdvanceDeduction(
      companyId,
      existing.employeeId,
    );
    const computed = computePayrollLine(structure, advanceDeduction);

    const written = await prisma.payrollLine.updateMany({
      where: draftLine(existing.id),
      data: {
        salaryStructureId: computed.salaryStructureId,
        basicSalary: computed.basicSalary,
        grossSalary: computed.grossSalary,
        totalAllowances: computed.totalAllowances,
        totalDeductions: computed.totalDeductions,
        advanceDeduction: computed.advanceDeduction,
        netSalary: computed.netSalary,
        allowanceBreakdown: computed.allowanceBreakdown,
        deductionBreakdown: computed.deductionBreakdown,
      },
    });
    if (written.count !== 1) {
      return res.status(409).json({ success: false, error: LINE_NOT_DRAFT });
    }
    const updated = await prisma.payrollLine.findUnique({ where: { id: existing.id }, include: payrollLineInclude });

    return res.status(200).json({
      success: true,
      data: updated,
      message: "Payroll recalculated",
    });
  } catch (error) {
    logger.error("Error recalculating payroll line:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to recalculate payroll" });
  }
};

export const processPayrollLine = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.payrollLine.findFirst({
      where: {
        id: req.params.lineId,
        payrollId: req.params.payrollId,
        payroll: { companyId, isDeleted: false },
      },
      include: { payroll: true, payslip: true },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Payroll line not found" });
    }
    if (!isLineEditable(existing)) {
      return res.status(400).json({
        success: false,
        error: "This payroll has already been processed",
      });
    }

    let updated;
    try {
      updated = await withCashAndBankTransaction(async (tx) => {
        // DRAFT -> PROCESSED, advances recovered and the payslip written, together; refused if another request was first.
        await processPayrollLineMoney(tx, {
          companyId,
          lineId: existing.id,
          recordedById: (req as AuthRequest).user?.id,
        });

        return tx.payrollLine.findUnique({
          where: { id: existing.id },
          include: payrollLineInclude,
        });
      });
    } catch (txError) {
      if (txError instanceof PayrollMoneyConflict) {
        return res.status(txError.statusCode).json({ success: false, error: txError.message });
      }
      throw txError;
    }

    await syncPayrollStatus(existing.payrollId);

    return res.status(200).json({
      success: true,
      data: updated,
      message: "Payroll processed and payslip generated",
    });
  } catch (error) {
    logger.error("Error processing payroll line:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to process payroll" });
  }
};

export const updatePayroll = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = payrollUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.payroll.findFirst({
      where: { id: req.params.payrollId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Payroll not found" });
    }
    if (
      existing.status === PayrollStatus.PROCESSED ||
      existing.status === PayrollStatus.PAID
    ) {
      return res.status(400).json({
        success: false,
        error: "Processed payrolls cannot be edited",
      });
    }

    const updated = await prisma.payroll.update({
      where: { id: existing.id },
      data: parsed.data,
      include: payrollInclude,
    });

    return res.status(200).json({ success: true, data: updated });
  } catch (error) {
    logger.error("Error updating payroll:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to update payroll" });
  }
};

export const updatePayrollLine = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = payrollLineUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.payrollLine.findFirst({
      where: {
        id: req.params.lineId,
        payrollId: req.params.payrollId,
        payroll: { companyId, isDeleted: false },
      },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Payroll line not found" });
    }
    if (!isLineEditable(existing)) {
      return res.status(400).json({
        success: false,
        error: "Only draft payroll lines can be edited",
      });
    }

    // The advance deduction is never typed: it is what the staff member's advances still owe, which is what processing
    // recovers. A figure sent that differs is refused, not quietly replaced.
    const { amount: owed } = await getLumpSumAdvanceDeduction(companyId, existing.employeeId);
    const advanceDeduction = Math.round(owed * 100) / 100;
    if (parsed.data.advanceDeduction !== undefined && Math.round(parsed.data.advanceDeduction * 100) !== Math.round(advanceDeduction * 100)) {
      return res.status(400).json({
        success: false,
        error:
          `The advance deduction is what this staff member's advances still owe (${formatMoney(advanceDeduction, await companyCurrency(companyId))}); ` +
          `it is not typed by hand. Nothing was changed.`,
      });
    }

    const computed = recomputeLineFromParts({
      basicSalary: parsed.data.basicSalary,
      allowanceBreakdown: parsed.data.allowanceBreakdown,
      deductionBreakdown: parsed.data.deductionBreakdown,
      advanceDeduction,
    });

    const written = await prisma.payrollLine.updateMany({ where: draftLine(existing.id), data: computed });
    if (written.count !== 1) {
      return res.status(409).json({ success: false, error: LINE_NOT_DRAFT });
    }
    const updated = await prisma.payrollLine.findUnique({ where: { id: existing.id }, include: payrollLineInclude });

    return res.status(200).json({ success: true, data: updated });
  } catch (error) {
    logger.error("Error updating payroll line:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to update payroll line" });
  }
};

export const paySalaryPayrollLine = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = paySalarySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.payrollLine.findFirst({
      where: {
        id: req.params.lineId,
        payrollId: req.params.payrollId,
        payroll: { companyId, isDeleted: false },
      },
      include: {
        payslip: true,
        employee: { select: { fullName: true } },
      },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Payroll line not found" });
    }
    if (
      getEffectiveLineStatus(existing) !== PayrollLineStatus.PROCESSED ||
      !existing.payslip
    ) {
      return res.status(400).json({
        success: false,
        error: "Only processed payroll lines can be marked as paid",
      });
    }

    const netAmount = existing.netSalary;
    const staffName = existing.employee?.fullName ?? "Staff";

    let updated;
    try {
      updated = await withCashAndBankTransaction(async (tx) => {
        // Line PAID + cash out + Salaries posted, together.
        await paySalaryLine(tx, {
          companyId,
          lineId: existing.id,
          accountId: parsed.data.accountId,
          netAmount,
          staffName,
          recordedById: (req as AuthRequest).user?.id,
        });

        return tx.payrollLine.findUnique({
          where: { id: existing.id },
          include: payrollLineInclude,
        });
      });
    } catch (txError) {
      const statusCode = (txError as { statusCode?: number }).statusCode;
      const message = txError instanceof Error ? txError.message : "Payment failed";
      if (statusCode) {
        return res.status(statusCode).json({ success: false, error: message });
      }
      throw txError;
    }

    await syncPayrollStatus(existing.payrollId);

    return res.status(200).json({
      success: true,
      data: updated,
      message: "Salary marked as paid",
    });
  } catch (error) {
    logger.error("Error paying salary:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to mark salary as paid" });
  }
};

export const bulkProcessPayrollLines = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = bulkProcessPayrollSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const payroll = await prisma.payroll.findFirst({
      where: { id: req.params.payrollId, companyId, isDeleted: false },
    });
    if (!payroll) {
      return res
        .status(404)
        .json({ success: false, error: "Payroll not found" });
    }

    const allLines = await prisma.payrollLine.findMany({
      where: {
        payrollId: payroll.id,
        ...(parsed.data.lineIds?.length
          ? { id: { in: parsed.data.lineIds } }
          : {}),
      },
      include: { payslip: true },
    });

    const targetLines = parsed.data.lineIds?.length
      ? allLines
      : allLines.filter((line) => isLineEditable(line));

    const processed: string[] = [];
    const failed: { lineId: string; reason: string }[] = [];

    for (const line of targetLines) {
      if (!isLineEditable(line)) {
        failed.push({
          lineId: line.id,
          reason: LINE_PROCESSED_ALREADY,
        });
        continue;
      }

      try {
        await withCashAndBankTransaction((tx) =>
          processPayrollLineMoney(tx, {
            companyId,
            lineId: line.id,
            recordedById: (req as AuthRequest).user?.id,
          }),
        );

        processed.push(line.id);
      } catch (err) {
        if (!(err instanceof PayrollMoneyConflict)) logger.error("Error processing payroll line:", err);
        failed.push({
          lineId: line.id,
          reason: lineFailureReason(err, "Failed to process payroll line"),
        });
      }
    }

    if (parsed.data.lineIds?.length) {
      for (const lineId of parsed.data.lineIds) {
        if (
          !processed.includes(lineId) &&
          !failed.some((f) => f.lineId === lineId)
        ) {
          failed.push({ lineId, reason: "Payroll line not found" });
        }
      }
    }

    await syncPayrollStatus(payroll.id);

    return res.status(200).json({
      success: true,
      data: { processed, failed },
      message: `${processed.length} payroll line(s) processed`,
    });
  } catch (error) {
    logger.error("Error bulk processing payroll lines:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to process payroll lines" });
  }
};

export const bulkPaySalaryPayrollLines = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = bulkPaySalarySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const payroll = await prisma.payroll.findFirst({
      where: { id: req.params.payrollId, companyId, isDeleted: false },
    });
    if (!payroll) {
      return res
        .status(404)
        .json({ success: false, error: "Payroll not found" });
    }

    const allLines = await prisma.payrollLine.findMany({
      where: {
        payrollId: payroll.id,
        ...(parsed.data.lineIds?.length
          ? { id: { in: parsed.data.lineIds } }
          : {}),
      },
      include: {
        payslip: true,
        employee: { select: { fullName: true } },
      },
    });

    const targetLines = parsed.data.lineIds?.length
      ? allLines
      : allLines.filter(
          (line) =>
            getEffectiveLineStatus(line) === PayrollLineStatus.PROCESSED &&
            line.payslip,
        );

    const processed: string[] = [];
    const failed: { lineId: string; reason: string }[] = [];

    for (const line of targetLines) {
      if (
        getEffectiveLineStatus(line) !== PayrollLineStatus.PROCESSED ||
        !line.payslip
      ) {
        failed.push({
          lineId: line.id,
          reason: "Only processed payroll lines can be marked as paid",
        });
        continue;
      }

      const netAmount = line.netSalary;
      const staffName = line.employee?.fullName ?? "Staff";

      try {
        await withCashAndBankTransaction((tx) =>
          paySalaryLine(tx, {
            companyId,
            lineId: line.id,
            accountId: parsed.data.accountId,
            netAmount,
            staffName,
            recordedById: (req as AuthRequest).user?.id,
          }),
        );

        processed.push(line.id);
      } catch (err) {
        if (!(err instanceof PayrollMoneyConflict) && !cashAndBankRuleMessage(err)) logger.error("Error paying salary line:", err);
        failed.push({ lineId: line.id, reason: lineFailureReason(err, "Failed to mark salary as paid") });
      }
    }

    if (parsed.data.lineIds?.length) {
      for (const lineId of parsed.data.lineIds) {
        if (
          !processed.includes(lineId) &&
          !failed.some((f) => f.lineId === lineId)
        ) {
          failed.push({ lineId, reason: "Payroll line not found" });
        }
      }
    }

    await syncPayrollStatus(payroll.id);

    return res.status(200).json({
      success: true,
      data: { processed, failed },
      message: `${processed.length} salary payment(s) completed`,
    });
  } catch (error) {
    logger.error("Error bulk paying salaries:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to pay salaries" });
  }
};

export const deletePayrollLine = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.payrollLine.findFirst({
      where: {
        id: req.params.lineId,
        payrollId: req.params.payrollId,
        payroll: { companyId, isDeleted: false },
      },
      include: { payslip: true, payroll: true },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Payroll line not found" });
    }
    if (!isLineEditable(existing)) {
      return res.status(400).json({
        success: false,
        error: "Only draft payroll lines can be deleted",
      });
    }

    const removed = await prisma.payrollLine.deleteMany({ where: draftLine(existing.id) });
    if (removed.count !== 1) {
      return res.status(409).json({ success: false, error: LINE_NOT_DRAFT });
    }

    const remaining = await prisma.payrollLine.count({
      where: { payrollId: existing.payrollId },
    });
    if (remaining === 0) {
      await prisma.payroll.update({
        where: { id: existing.payrollId },
        data: { isDeleted: true, status: PayrollStatus.CANCELLED },
      });
    } else {
      await syncPayrollStatus(existing.payrollId);
    }

    return res.status(200).json({ success: true, message: "Payroll line removed" });
  } catch (error) {
    logger.error("Error deleting payroll line:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to delete payroll line" });
  }
};

export const listPayslips = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const payrollId = req.query.payrollId as string | undefined;
    const employeeId = req.query.employeeId as string | undefined;

    const rows = await prisma.payslip.findMany({
      where: {
        companyId,
        ...(payrollId ? { payrollId } : {}),
        ...(employeeId ? { employeeId } : {}),
        payroll: { isDeleted: false },
      },
      include: payslipInclude,
      orderBy: { createdAt: "desc" },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing payslips:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to list payslips" });
  }
};

export const getPayslipById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const row = await prisma.payslip.findFirst({
      where: { id: req.params.payslipId, companyId },
      include: payslipInclude,
    });
    if (!row) {
      return res
        .status(404)
        .json({ success: false, error: "Payslip not found" });
    }

    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    logger.error("Error fetching payslip:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch payslip" });
  }
};

export const deletePayroll = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.payroll.findFirst({
      where: { id: req.params.payrollId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Payroll not found" });
    }

    /*
     * A PAID PAYROLL RUN CANNOT BE DELETED (the owner's un-record ruling 5, 16 November 2026):
     *
     *   "Journal entries left behind by a deleted run is the un-record family at its worst: money in
     *    the books pointing at something that no longer exists. If it must be undone, it is reversed
     *    and visible, never removed."
     *
     * Payroll money moves per LINE - `paySalaryLine` posts a PAYROLL_LINE journal entry for each - so
     * a run with paid lines has money in the books. This used to soft-delete any run at all, DRAFT,
     * PROCESSED or PAID, and set it CANCELLED, taking those entries' subject out of every list.
     *
     * PROCESSED is refused too, and that is not an extension of his ruling but the closing of a
     * bypass: `deletePayrollLine` forty lines above already refuses with "Only draft payroll lines can
     * be deleted", so a processed line could never be removed on its own - and deleting the whole run
     * removed it anyway. The run was the way round the line's own rule.
     *
     * AND THE REFUSAL DOES NOT OFFER A WAY BACK, because there is not one. `payroll-money.service.ts`
     * exports `paySalaryLine`, `recoverSalaryAdvances`, `disburseSalaryAdvance` and
     * `cancelSalaryAdvance`, and nothing that un-pays a line or reverses its entry. His "reversed and
     * visible" is the right answer and it is unbuilt, so this says so rather than naming a route that
     * does not exist.
     */
    const committed = await prisma.payrollLine.findMany({
      where: { payrollId: existing.id, status: { not: PayrollLineStatus.DRAFT } },
      select: { id: true, status: true },
    });
    if (committed.length > 0) {
      const paid = committed.filter((l) => l.status === PayrollLineStatus.PAID).length;
      return res.status(409).json({
        success: false,
        code: "PAYROLL_NOT_DELETABLE",
        error:
          paid > 0
            ? `This payroll has ${paid} paid line(s): money has left the company and the books have an entry for it. ` +
              `Deleting the run would leave those entries pointing at a record nobody can see. There is no way to un-pay a ` +
              `payroll line yet, so the run stays. Nothing was changed.`
            : `This payroll has ${committed.length} processed line(s). Processing has already recovered any salary ` +
              `advances in the books, and nothing can put a processed line back to draft - no screen and no route does ` +
              `that - so the run stays. Nothing was changed.`,
      });
    }

    await prisma.payroll.update({
      where: { id: existing.id },
      data: { isDeleted: true, status: PayrollStatus.CANCELLED },
    });

    return res.status(200).json({ success: true, message: "Payroll cancelled" });
  } catch (error) {
    logger.error("Error deleting payroll:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to cancel payroll" });
  }
};
