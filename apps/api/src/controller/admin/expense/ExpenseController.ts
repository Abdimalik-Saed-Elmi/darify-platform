import { COMPANY_BOOK } from "@/services/books/books.service"; // brief 9 AS (R6-E-1)
import { Request, Response } from "express";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { notCancelled } from "@/utils/mongo-filters";

const ACTIVE_EXPENSE = notCancelled("Expense");
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  applyManagerBuildingId,
  denyIfManagerBuildingDenied,
} from "@/utils/manager-scope";
import type { AuthRequest } from "@/types/authTypes";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { assertOwnerChargeUnitInPm, findActiveUnitOwnerId } from "@/services/owner-charge.service";
import { UnitNotInPropertyManagementError } from "@/business/pm/pm-unit-scope";
import { deleteExpensePermanently } from "@/services/financial/expense-delete.service";
import {
  ensureExpenseCategoriesLinked,
  linkExpenseCategory,
} from "@/services/books/books.service";
import {
  syncExpenseMoney,
  type ExpenseBooksState,
} from "@/services/financial/expense-money.service";
import { hasAtMostTwoDecimals } from "@/validation/admin/unit-type/UnitTypeValidation";

/** An Expense is money in cents: more than two decimals is refused 400, never rounded. */
const EXPENSE_AMOUNT_NOT_IN_CENTS = "Amount must be a number with at most two decimals";

const DAY_MS = 24 * 60 * 60 * 1000;

/** "YYYY-MM-DD" (or an ISO date) → the expense date; null when missing or invalid. */
function parseExpenseDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== "string" || !value.trim()) return null;
  const v = value.trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00.000Z`) : new Date(v);
  return Number.isNaN(date.getTime()) ? null : date;
}

const booksState = (e: {
  id: string;
  title: string;
  amount: number;
  accountId: string | null;
  categoryId: string;
  expenseDate: Date | null;
  createdAt: Date;
  buildingId: string | null;
  unitId: string | null;
  isOwnerChargeable: boolean;
}): ExpenseBooksState => ({
  id: e.id,
  title: e.title,
  amount: e.amount,
  accountId: e.accountId,
  categoryId: e.categoryId,
  expenseDate: e.expenseDate,
  createdAt: e.createdAt,
  buildingId: e.buildingId,
  unitId: e.unitId,
  isOwnerChargeable: e.isOwnerChargeable,
});

const expenseInclude = {
  category: { select: { id: true, name: true } },
  building: { select: { id: true, name: true } },
  unit: { select: { id: true, unitNumber: true } },
  account: { select: { id: true, name: true } },
  supplier: { select: { id: true, name: true } },
  maintenanceRequest: { select: { id: true, title: true, status: true } },
} as const;

const parseBool = (value: unknown, defaultVal = false): boolean => {
  if (value === undefined || value === null) return defaultVal;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value === "true" || value === "1";
  return defaultVal;
};

const assertBranchBelongsToCompany = async (
  branchId: string,
  companyId: string
): Promise<boolean> => {
  const branch = await prisma.building.findUnique({
    where: { id: branchId },
    select: { companyId: true },
  });
  return !!branch && branch.companyId === companyId;
};

// ===================== EXPENSE CATEGORY =====================

export const getExpenseCategories = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { search, includeInactive } = req.query;
    const where: Record<string, unknown> = { companyId };
    if (!parseBool(includeInactive, false)) {
      where.isDeleted = false;
      where.isActive = true;
    }

    if (search) {
      where.name = { contains: String(search), mode: "insensitive" };
    }

    // Every Expense Category is an expense Ledger Account: link old ones lazily.
    try {
      await ensureExpenseCategoriesLinked(prisma, companyId);
    } catch (linkError) {
      logger.error("Error linking expense categories to Ledger Accounts:", linkError);
    }

    const categories = await prisma.expenseCategory.findMany({
      where,
      orderBy: { name: "asc" },
      include: {
        _count: { select: { expenses: true } },
        ledgerAccount: { select: { id: true, name: true, code: true, isActive: true } },
      },
    });

    const data = categories.map(({ _count, ...c }) => ({
      ...c,
      expenseCount: _count.expenses,
    }));

    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("Error fetching expense categories:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch expense categories" });
  }
};

export const getExpenseCategoryById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { categoryId } = req.params;

    const category = await prisma.expenseCategory.findFirst({
      where: { id: categoryId, companyId, isDeleted: false },
      include: {
        _count: { select: { expenses: true } },
      },
    });

    if (!category) {
      return res
        .status(404)
        .json({ success: false, error: "Expense category not found" });
    }

    const { _count, ...rest } = category;
    return res.status(200).json({
      success: true,
      data: { ...rest, expenseCount: _count.expenses },
    });
  } catch (error) {
    logger.error("Error fetching expense category:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch expense category" });
  }
};

export const createExpenseCategory = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { name, description, ledgerAccountId } = req.body;
    if (!name?.trim()) {
      return res
        .status(400)
        .json({ success: false, error: "Category name is required" });
    }

    // Optionally point at an existing expense Ledger Account; otherwise the
    // category gets its own (an Expense Category is an expense Ledger Account).
    if (ledgerAccountId) {
      const account = await prisma.ledgerAccount.findFirst({
        where: { id: String(ledgerAccountId), companyId, kind: "EXPENSE", isActive: true },
        select: { id: true },
      });
      if (!account) {
        return res
          .status(400)
          .json({ success: false, error: "Choose an active expense Ledger Account" });
      }
    }

    const category = await withCashAndBankTransaction(async (tx) => {
      const created = await tx.expenseCategory.create({
        data: {
          name: name.trim(),
          description: description?.trim() || null,
          companyId,
          ...(ledgerAccountId ? { ledgerAccountId: String(ledgerAccountId) } : {}),
        },
      });
      if (created.ledgerAccountId) return created;
      const linkedId = await linkExpenseCategory(tx, companyId, created);
      return { ...created, ledgerAccountId: linkedId };
    });

    return res.status(201).json({
      success: true,
      data: category,
      message: "Expense category created successfully",
    });
  } catch (error: any) {
    if (error?.code === "P2002") {
      return res.status(400).json({
        success: false,
        error: "A category with this name already exists for your company",
      });
    }
    logger.error("Error creating expense category:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to create expense category" });
  }
};

export const updateExpenseCategory = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { categoryId } = req.params;
    const { name, description, isActive } = req.body;

    const existing = await prisma.expenseCategory.findFirst({
      where: { id: categoryId, companyId, isDeleted: false },
    });

    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Expense category not found" });
    }

    const data: Record<string, unknown> = {};
    if (name !== undefined) {
      if (!String(name).trim()) {
        return res
          .status(400)
          .json({ success: false, error: "Category name cannot be empty" });
      }
      data.name = String(name).trim();
    }
    if (description !== undefined)
      data.description = description?.trim() || null;
    if (isActive !== undefined) data.isActive = parseBool(isActive, true);

    const category = await prisma.expenseCategory.update({
      where: { id: categoryId },
      data,
    });

    return res.status(200).json({
      success: true,
      data: category,
      message: "Expense category updated successfully",
    });
  } catch (error: any) {
    if (error?.code === "P2002") {
      return res.status(400).json({
        success: false,
        error: "A category with this name already exists for your company",
      });
    }
    logger.error("Error updating expense category:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to update expense category" });
  }
};

export const deleteExpenseCategory = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { categoryId } = req.params;

    const existing = await prisma.expenseCategory.findFirst({
      where: { id: categoryId, companyId, isDeleted: false },
    });

    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Expense category not found" });
    }

    const expenseCount = await prisma.expense.count({
      where: { categoryId },
    });

    if (expenseCount > 0) {
      return res.status(400).json({
        success: false,
        error:
          "Cannot delete category that has expenses. Remove or reassign expenses first.",
      });
    }

    await prisma.expenseCategory.update({
      where: { id: categoryId },
      data: { isDeleted: true, isActive: false },
    });

    return res.status(200).json({
      success: true,
      message: "Expense category deleted successfully",
    });
  } catch (error) {
    logger.error("Error deleting expense category:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to delete expense category" });
  }
};

// ===================== EXPENSE =====================

export const getExpenses = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const {
      search,
      skip = "0",
      take = "20",
      branchId,
      categoryId,
    } = req.query;

    // Cancelled Expenses are listed (marked Cancelled) only when asked for.
    const status = req.query.status === "CANCELLED" ? "CANCELLED" : null;
    const includeCancelled = req.query.includeCancelled === "true";
    const where: Prisma.ExpenseWhereInput = {
      companyId,
      ...(status === "CANCELLED"
        ? { cancelledAt: { not: null } }
        : includeCancelled
          ? {}
          : { AND: [ACTIVE_EXPENSE] }),
    };

    if (search) {
      where.OR = [
        { title: { contains: String(search), mode: "insensitive" } },
        { description: { contains: String(search), mode: "insensitive" } },
      ];
    }
    if (branchId) where.buildingId = String(branchId);
    if (categoryId) where.categoryId = String(categoryId);
    if (req.query.unitId) where.unitId = String(req.query.unitId);
    if (req.query.maintenanceRequestId) {
      where.maintenanceRequestId = String(req.query.maintenanceRequestId);
    }
    if (!applyManagerBuildingId(req, res, where, branchId ? String(branchId) : undefined)) {
      return;
    }

    const skipN = parseInt(String(skip), 10) || 0;
    const takeN = Math.min(parseInt(String(take), 10) || 20, 100);

    const [expenses, total] = await Promise.all([
      prisma.expense.findMany({
        where,
        include: expenseInclude,
        skip: skipN,
        take: takeN,
        orderBy: { createdAt: "desc" },
      }),
      prisma.expense.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        expenses,
        total,
        pages: Math.ceil(total / takeN) || 1,
      },
    });
  } catch (error) {
    logger.error("Error fetching expenses:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch expenses" });
  }
};

/** GET /api/v1/admin/expenses/summary-by-category — amounts aggregated per category */
export const getExpenseSummaryByCategory = async (
  req: Request,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const summaryWhere: Prisma.ExpenseWhereInput = { companyId, AND: [ACTIVE_EXPENSE] };
    if (!applyManagerBuildingId(req, res, summaryWhere)) return;

    const grouped = await prisma.expense.groupBy({
      by: ["categoryId"],
      where: summaryWhere,
      _sum: { amount: true },
    });

    const categoryIds = grouped.map((g) => g.categoryId);
    const categories = await prisma.expenseCategory.findMany({
      where: {
        id: { in: categoryIds },
        companyId,
        isDeleted: false,
      },
      select: { id: true, name: true },
    });
    const nameById = new Map(categories.map((c) => [c.id, c.name]));

    const rows = grouped
      .map((g) => ({
        categoryId: g.categoryId,
        categoryName: nameById.get(g.categoryId) ?? "Unknown category",
        totalAmount: g._sum.amount ?? 0,
      }))
      .sort((a, b) => b.totalAmount - a.totalAmount);

    const grandTotal = rows.reduce((s, r) => s + r.totalAmount, 0);

    return res.status(200).json({
      success: true,
      data: { rows, grandTotal },
    });
  } catch (error) {
    logger.error("Error fetching expense summary by category:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch expense summary",
    });
  }
};

export const getExpenseById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { expenseId } = req.params;

    const expense = await prisma.expense.findUnique({
      where: { id: expenseId },
      include: {
        category: true,
        building: { select: { id: true, name: true, companyId: true } },
        unit: { select: { id: true, unitNumber: true } },
        account: { select: { id: true, name: true } },
        maintenanceRequest: { select: { id: true, title: true, status: true } },
      },
    });

    if (!expense || expense.companyId !== companyId) {
      return res.status(404).json({ success: false, error: "Expense not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, expense.buildingId)) return;

    return res.status(200).json({ success: true, data: expense });
  } catch (error) {
    logger.error("Error fetching expense:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch expense" });
  }
};


type HttpError = Error & { statusCode?: number };
const httpError = (statusCode: number, message: string): HttpError =>
  Object.assign(new Error(message), { statusCode });

const parseOptionalId = (value: unknown): string | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  return String(value);
};

/**
 * Resolve the Unit / Maintenance Request an Expense points at, and the
 * Building implied by them. Throws HttpError(400) for foreign or mismatched ids.
 */
async function resolveExpenseLinks(
  companyId: string,
  input: {
    buildingId: string | null;
    unitId: string | null;
    maintenanceRequestId: string | null;
  },
): Promise<{
  buildingId: string | null;
  unitId: string | null;
  maintenanceRequestId: string | null;
}> {
  let { buildingId } = input;

  if (input.maintenanceRequestId) {
    const request = await prisma.maintenanceRequest.findFirst({
      where: { id: input.maintenanceRequestId, companyId, isDeleted: false },
      select: { buildingId: true },
    });
    if (!request) throw httpError(400, "Maintenance request not found");
    if (buildingId && buildingId !== request.buildingId) {
      throw httpError(400, "Maintenance request belongs to a different building");
    }
    buildingId = request.buildingId;
  }

  if (input.unitId) {
    const unit = await prisma.unit.findFirst({
      where: { id: input.unitId, companyId, isDeleted: false },
      select: { buildingId: true },
    });
    if (!unit) throw httpError(400, "Unit not found");
    if (buildingId && buildingId !== unit.buildingId) {
      throw httpError(400, "Unit is not in the selected building");
    }
    buildingId = unit.buildingId;
  }

  return {
    buildingId,
    unitId: input.unitId,
    maintenanceRequestId: input.maintenanceRequestId,
  };
}

/** An Owner-chargeable Expense needs a Unit with an active Ownership. */
async function assertOwnerToCharge(
  companyId: string,
  isOwnerChargeable: boolean,
  unitId: string | null,
  /** The Expense's date: the day of the work (ledger review F4). */
  workDate: Date,
) {
  if (!isOwnerChargeable) return;
  if (!unitId) throw httpError(400, "Select a unit to charge the owner");
  const ownerId = await findActiveUnitOwnerId(prisma, companyId, unitId);
  if (!ownerId) throw httpError(400, "This unit has no owner to charge");
  // Brief 17: and the Unit must be in Property Management on the Expense's date (409,
  // UNIT_NOT_IN_PROPERTY_MANAGEMENT). The service refuses it too (syncExpenseOwnerCharge); here it is
  // refused before anything is written.
  await assertOwnerChargeUnitInPm(prisma, companyId, unitId, workDate);
}

/** The Supplier an Expense was bought from (optional): its id, null to clear, or a 400. */
async function resolveExpenseSupplier(companyId: string, supplierId: unknown): Promise<string | null> {
  const id = parseOptionalId(supplierId);
  if (!id) return null;
  const supplier = await prisma.supplier.findFirst({ where: { id, companyId }, select: { id: true } });
  if (!supplier) throw Object.assign(new Error("Supplier not found"), { statusCode: 400 });
  return supplier.id;
}

/** Thrown inside a transaction so that it writes nothing, when the refusal has been sent already. */
class AlreadyAnswered extends Error {}

const respondHttpError = (res: Response, error: unknown): boolean => {
  if (error instanceof AlreadyAnswered) return true;
  const status = (error as HttpError)?.statusCode;
  if (status && status >= 400 && status < 500) {
    // Brief 17: the Property Management refusal carries its code; every other answer is as it was.
    const code = error instanceof UnitNotInPropertyManagementError ? { code: error.code } : {};
    res.status(status).json({ success: false, error: (error as Error).message, ...code });
    return true;
  }
  return false;
};

/**
 * The Expense as it is now: the first read of every attempt at changing it. The row a request read before its
 * transaction may be gone, cancelled, moved or changed by the time it writes, so nothing here is decided from it.
 */
async function readExpenseToChange(
  tx: Prisma.TransactionClient,
  req: Request,
  res: Response,
  target: { companyId: string; expenseId: string; whenCancelled: string },
) {
  const current = await tx.expense.findFirst({ where: { id: target.expenseId, companyId: target.companyId } });
  if (!current) throw httpError(404, "Expense not found");
  if (denyIfManagerBuildingDenied(req, res, current.buildingId)) throw new AlreadyAnswered();
  // Read from the row, not put in the `where`: on MongoDB an Expense may have no cancelledAt field at all.
  if (current.cancelledAt) throw httpError(409, target.whenCancelled);
  return current;
}

type ExpenseRow = Awaited<ReturnType<typeof readExpenseToChange>>;

/** Did anything an edit was checked against, or fills in when the request leaves it out, change since it was read? */
const editedFromAnotherState = (read: ExpenseRow, current: ExpenseRow): boolean =>
  read.accountId !== current.accountId ||
  read.buildingId !== current.buildingId ||
  read.unitId !== current.unitId ||
  read.maintenanceRequestId !== current.maintenanceRequestId ||
  read.isOwnerChargeable !== current.isOwnerChargeable ||
  read.amount !== current.amount ||
  read.expenseDate?.getTime() !== current.expenseDate?.getTime();

const CANCELLED_CANNOT_CHANGE = "A cancelled expense cannot be changed";
const ALREADY_CANCELLED = "This expense is already cancelled";

export const createExpense = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const {
      title,
      amount,
      description,
      categoryId,
      branchId,
      accountId,
      unitId,
      maintenanceRequestId,
      isOwnerChargeable,
      expenseDate,
      supplierId,
    } = req.body;

    if (!title?.trim()) {
      return res
        .status(400)
        .json({ success: false, error: "Expense title is required" });
    }
    if (categoryId === undefined || categoryId === null || categoryId === "") {
      return res
        .status(400)
        .json({ success: false, error: "Expense category is required" });
    }

    const amountNum =
      typeof amount === "string" ? parseFloat(amount) : Number(amount);
    if (Number.isNaN(amountNum) || amountNum < 0) {
      return res
        .status(400)
        .json({ success: false, error: "Valid amount is required" });
    }
    // In cents, or refused before anything is written (never rounded): the shared money rule's own test.
    if (!hasAtMostTwoDecimals(amountNum)) {
      return res.status(400).json({ success: false, error: EXPENSE_AMOUNT_NOT_IN_CENTS });
    }

    const spentOn = parseExpenseDate(expenseDate);
    if (!spentOn) {
      return res
        .status(400)
        .json({ success: false, error: "Expense date is required" });
    }
    if (spentOn.getTime() > Date.now() + DAY_MS) {
      return res
        .status(400)
        .json({ success: false, error: "Expense date cannot be in the future" });
    }
    // An Expense is paid from a Cash & Bank Account (its Journal Entry's other side).
    if (!accountId) {
      return res.status(400).json({
        success: false,
        error: "Choose the Cash & Bank Account the expense was paid from",
      });
    }

    const category = await prisma.expenseCategory.findFirst({
      where: {
        id: String(categoryId),
        companyId,
        isDeleted: false,
        isActive: true,
      },
    });
    if (!category) {
      return res.status(400).json({
        success: false,
        error: "Invalid or inactive expense category",
      });
    }

    let resolvedAccountId: string | undefined;
    if (accountId) {
      const account = await prisma.account.findFirst({
        where: {
          id: String(accountId),
          companyId,
          isDeleted: false,
          isActive: true,
          ...COMPANY_BOOK, // brief 9 AS (R6-E-1): never an association's money Account
        },
      });
      if (!account) {
        return res.status(400).json({
          success: false,
          error: "Invalid or inactive Cash & Bank Account",
        });
      }
      resolvedAccountId = account.id;
    }

    let resolvedBuildingId: string | undefined;
    if (branchId) {
      const ok = await assertBranchBelongsToCompany(String(branchId), companyId);
      if (!ok) {
        return res
          .status(400)
          .json({ success: false, error: "Branch not found for this company" });
      }
      resolvedBuildingId = String(branchId);
    }

    const links = await resolveExpenseLinks(companyId, {
      buildingId: resolvedBuildingId ?? null,
      unitId: parseOptionalId(unitId) ?? null,
      maintenanceRequestId: parseOptionalId(maintenanceRequestId) ?? null,
    });
    resolvedBuildingId = links.buildingId ?? undefined;
    const chargeOwner = parseBool(isOwnerChargeable, false);
    await assertOwnerToCharge(companyId, chargeOwner, links.unitId, spentOn);
    const resolvedSupplierId = await resolveExpenseSupplier(companyId, supplierId);

    if (req.managerScope) {
      if (!resolvedBuildingId && req.managerScope.buildingIds.length === 1) {
        resolvedBuildingId = req.managerScope.buildingIds[0];
      }
      if (!resolvedBuildingId) {
        return res.status(400).json({
          success: false,
          error: "Building is required",
        });
      }
      if (denyIfManagerBuildingDenied(req, res, resolvedBuildingId)) return;
    }

    const { expense, warning } = await withCashAndBankTransaction(async (tx) => {
      const created = await tx.expense.create({
        data: {
          title: title.trim(),
          amount: amountNum,
          description: description?.trim() || null,
          companyId,
          categoryId: String(categoryId),
          isOwnerChargeable: chargeOwner,
          expenseDate: spentOn,
          ...(resolvedBuildingId ? { buildingId: resolvedBuildingId } : {}),
          ...(resolvedAccountId ? { accountId: resolvedAccountId } : {}),
          ...(resolvedSupplierId ? { supplierId: resolvedSupplierId } : {}),
          ...(links.unitId ? { unitId: links.unitId } : {}),
          ...(links.maintenanceRequestId
            ? { maintenanceRequestId: links.maintenanceRequestId }
            : {}),
        },
        include: expenseInclude,
      });

      // Cash & Bank, Owner Charge and Journal Entry, in this transaction. A cash or mobile money account that cannot
      // pay it refuses it here (400, rolled back); a bank account below zero comes back as `warning`.
      const money = await syncExpenseMoney(tx, {
        companyId,
        expenseId: created.id,
        before: null,
        after: booksState(created),
        recordedById: (req as AuthRequest).user?.id,
      });

      return { expense: created, warning: money.warning };
    });

    return res.status(201).json({
      success: true,
      data: expense,
      message: "Expense created successfully",
      ...(warning ? { warning } : {}),
    });
  } catch (error) {
    if (respondHttpError(res, error)) return;
    logger.error("Error creating expense:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to create expense" });
  }
};

export const updateExpense = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { expenseId } = req.params;
    const {
      title,
      amount,
      description,
      categoryId,
      branchId,
      accountId,
      unitId,
      maintenanceRequestId,
      isOwnerChargeable,
      expenseDate,
      supplierId,
    } = req.body;

    const existing = await prisma.expense.findUnique({
      where: { id: expenseId },
    });

    if (!existing || existing.companyId !== companyId) {
      return res.status(404).json({ success: false, error: "Expense not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.buildingId)) return;
    if (existing.cancelledAt) {
      return res.status(409).json({ success: false, error: CANCELLED_CANNOT_CHANGE });
    }

    const data: Prisma.ExpenseUncheckedUpdateInput = {};

    if (expenseDate !== undefined) {
      const spentOn = parseExpenseDate(expenseDate);
      if (!spentOn) {
        return res
          .status(400)
          .json({ success: false, error: "Expense date is required" });
      }
      if (spentOn.getTime() > Date.now() + DAY_MS) {
        return res
          .status(400)
          .json({ success: false, error: "Expense date cannot be in the future" });
      }
      data.expenseDate = spentOn;
    }

    if (title !== undefined) {
      if (!String(title).trim()) {
        return res
          .status(400)
          .json({ success: false, error: "Title cannot be empty" });
      }
      data.title = String(title).trim();
    }
    let nextAmount = existing.amount;
    if (amount !== undefined) {
      const amountNum =
        typeof amount === "string" ? parseFloat(amount) : Number(amount);
      if (Number.isNaN(amountNum) || amountNum < 0) {
        return res
          .status(400)
          .json({ success: false, error: "Valid amount is required" });
      }
      if (!hasAtMostTwoDecimals(amountNum)) {
        return res.status(400).json({ success: false, error: EXPENSE_AMOUNT_NOT_IN_CENTS });
      }
      data.amount = amountNum;
      nextAmount = amountNum;
    }
    if (description !== undefined)
      data.description = description?.trim() || null;
    if (supplierId !== undefined) data.supplierId = await resolveExpenseSupplier(companyId, supplierId);

    if (categoryId !== undefined) {
      const category = await prisma.expenseCategory.findFirst({
        where: {
          id: String(categoryId),
          companyId,
          isDeleted: false,
          isActive: true,
        },
      });
      if (!category) {
        return res.status(400).json({
          success: false,
          error: "Invalid or inactive expense category",
        });
      }
      data.categoryId = String(categoryId);
    }

    let nextBuildingId = existing.buildingId;
    if (branchId !== undefined) {
      if (branchId === null || branchId === "") {
        nextBuildingId = null;
      } else {
        const ok = await assertBranchBelongsToCompany(
          String(branchId),
          companyId
        );
        if (!ok) {
          return res.status(400).json({
            success: false,
            error: "Branch not found for this company",
          });
        }
        nextBuildingId = String(branchId);
      }
    }

    let nextAccountId = existing.accountId;
    if (accountId !== undefined) {
      if (accountId === null || accountId === "") {
        nextAccountId = null;
      } else if (String(accountId) !== existing.accountId) {
        const account = await prisma.account.findFirst({
          where: {
            id: String(accountId),
            companyId,
            isDeleted: false,
            isActive: true,
            ...COMPANY_BOOK, // brief 9 AS (R6-E-1): never an association's money Account
          },
        });
        if (!account) {
          return res.status(400).json({
            success: false,
            error: "Invalid or inactive Cash & Bank Account",
          });
        }
        nextAccountId = account.id;
      }
    }
    data.accountId = nextAccountId;

    const requestedUnitId = parseOptionalId(unitId);
    const requestedRequestId = parseOptionalId(maintenanceRequestId);
    // A building change without an explicit unit/request drops links that no longer fit.
    const buildingChanged = nextBuildingId !== existing.buildingId;
    const links = await resolveExpenseLinks(companyId, {
      buildingId: nextBuildingId,
      unitId:
        requestedUnitId !== undefined
          ? requestedUnitId
          : buildingChanged
            ? null
            : existing.unitId,
      maintenanceRequestId:
        requestedRequestId !== undefined
          ? requestedRequestId
          : buildingChanged
            ? null
            : existing.maintenanceRequestId,
    });
    data.buildingId = links.buildingId;
    data.unitId = links.unitId;
    data.maintenanceRequestId = links.maintenanceRequestId;
    if (links.buildingId !== existing.buildingId) {
      if (denyIfManagerBuildingDenied(req, res, links.buildingId)) return;
    }

    const chargeOwner =
      isOwnerChargeable === undefined
        ? existing.isOwnerChargeable
        : parseBool(isOwnerChargeable, false);
    data.isOwnerChargeable = chargeOwner && !!links.unitId;
    const chargeTargetChanged =
      chargeOwner &&
      (!existing.isOwnerChargeable || links.unitId !== existing.unitId);
    if (chargeTargetChanged) {
      await assertOwnerToCharge(companyId, chargeOwner, links.unitId, (data.expenseDate as Date | undefined) ?? existing.expenseDate ?? existing.createdAt);
    }

    if (existing.accountId && !nextAccountId && nextAmount > 0) {
      return res.status(400).json({
        success: false,
        error: "Choose the Cash & Bank Account the expense was paid from",
      });
    }

    const { expense, warning } = await withCashAndBankTransaction(async (tx) => {
      const current = await readExpenseToChange(tx, req, res, { companyId, expenseId, whenCancelled: CANCELLED_CANNOT_CHANGE });
      if (editedFromAnotherState(existing, current)) {
        throw httpError(409, "The expense was changed by someone else; reload it and try again");
      }
      const updated = await tx.expense.update({
        where: { id: expenseId },
        data,
        include: expenseInclude,
      });

      // Cash & Bank difference, Owner Charge, and Journal Entry re-posted if its lines changed. A raise or a move a
      // cash or mobile money account cannot pay is refused here (400, rolled back); a bank account below zero comes
      // back as `warning`.
      const money = await syncExpenseMoney(tx, {
        companyId,
        expenseId: updated.id,
        before: booksState(current),
        after: booksState(updated),
        recordedById: (req as AuthRequest).user?.id,
      });

      return { expense: updated, warning: money.warning };
    });

    return res.status(200).json({
      success: true,
      data: expense,
      message: "Expense updated successfully",
      ...(warning ? { warning } : {}),
    });
  } catch (error) {
    if (respondHttpError(res, error)) return;
    logger.error("Error updating expense:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to update expense" });
  }
};

/**
 * DELETE /expenses/:expenseId/permanent — gone for good, only when that leaves
 * the books as they are: a cancelled Expense, or an old one that never moved
 * money. One still in the books must be cancelled first (409).
 */
export const deleteExpensePermanentlyHandler = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    if (req.managerScope) {
      return res.status(403).json({ success: false, error: "Only an admin can delete an expense permanently" });
    }
    const existing = await prisma.expense.findFirst({ where: { id: req.params.expenseId, companyId } });
    if (!existing) return res.status(404).json({ success: false, error: "Expense not found" });
    if (denyIfManagerBuildingDenied(req, res, existing.buildingId)) return;
    const deleted = await withCashAndBankTransaction((tx) =>
      deleteExpensePermanently(tx, { companyId, expenseId: existing.id }),
    );
    return res.status(200).json({ success: true, data: deleted, message: "Expense deleted permanently" });
  } catch (error) {
    if (respondHttpError(res, error)) return;
    logger.error("Error deleting expense:", error);
    return res.status(500).json({ success: false, error: "Failed to delete expense" });
  }
};

/**
 * POST /expenses/:expenseId/cancel { reason } (also DELETE /expenses/:expenseId
 * with the reason in the body or ?reason=). An Expense is never deleted: it is
 * cancelled by a Reversal — money back into its Cash & Bank Account, Owner
 * Charge reversed, Journal Entry reversed — and stays listed as Cancelled.
 */
export const cancelExpense = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { expenseId } = req.params;

    const existing = await prisma.expense.findUnique({
      where: { id: expenseId },
    });

    if (!existing || existing.companyId !== companyId) {
      return res.status(404).json({ success: false, error: "Expense not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.buildingId)) return;
    if (existing.cancelledAt) {
      return res.status(409).json({ success: false, error: ALREADY_CANCELLED });
    }
    const rawReason =
      (req.body && typeof req.body.reason === "string" ? req.body.reason : undefined) ??
      (typeof req.query.reason === "string" ? req.query.reason : "");
    const reason = rawReason.trim();
    if (!reason) {
      return res.status(400).json({
        success: false,
        error: "Give a reason for cancelling this expense",
        code: "REASON_REQUIRED",
      });
    }
    const userId = (req as AuthRequest).user?.id ?? null;

    const expense = await withCashAndBankTransaction(async (tx) => {
      const current = await readExpenseToChange(tx, req, res, { companyId, expenseId, whenCancelled: ALREADY_CANCELLED });
      // Marked before its money moves, so that a request changing the same Expense is met here.
      const cancelled = await tx.expense.update({
        where: { id: expenseId },
        data: { cancelledAt: new Date(), cancelReason: reason, cancelledById: userId },
        include: expenseInclude,
      });
      await syncExpenseMoney(tx, {
        companyId,
        expenseId: current.id,
        before: booksState(current),
        after: null,
        reason,
        recordedById: userId,
      });
      return cancelled;
    });

    return res.status(200).json({
      success: true,
      data: expense,
      message: "Expense cancelled",
    });
  } catch (error) {
    if (respondHttpError(res, error)) return;
    logger.error("Error cancelling expense:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to cancel expense" });
  }
};
