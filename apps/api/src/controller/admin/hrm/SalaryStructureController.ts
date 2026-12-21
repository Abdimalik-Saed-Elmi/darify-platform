import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import { withAddedCompanyId } from "@/lib/added-company-id";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  salaryStructureCreateSchema,
  salaryStructureUpdateSchema,
} from "@/validation/admin/hrm/HrmValidation";

const structureInclude = {
  employee: {
    select: { id: true, fullName: true, employeeCode: true, email: true },
  },
  allowances: { include: { allowance: true } },
  deductions: { include: { deduction: true } },
} as const;

async function computeGross(
  companyId: string,
  basicSalary: number,
  allowanceIds: string[],
): Promise<number> {
  if (!allowanceIds.length) return basicSalary;
  const allowances = await prisma.allowance.findMany({
    where: {
      id: { in: allowanceIds },
      companyId,
      isDeleted: false,
      isActive: true,
    },
  });
  const total = allowances.reduce((s, a) => s + a.amount, 0);
  return basicSalary + total;
}

/**
 * The allowance and deduction ids a structure names that it may not: the first refusal, or null.
 *
 * An id of another Company is refused (404, as for any other id of another Company). A deleted allowance or deduction
 * of this Company is refused unless the structure already links it: the edit form sends every link the structure
 * has, a deleted one included, and a raise must not be refused for a link nobody chose again. A deleted one is still
 * left out of the gross and of payroll.
 */
async function foreignPartsRefusal(
  companyId: string,
  allowanceIds: string[] | undefined,
  deductionIds: string[] | undefined,
  linked: { allowanceIds: string[]; deductionIds: string[] } = { allowanceIds: [], deductionIds: [] },
): Promise<string | null> {
  const refused = (ids: string[] | undefined, rows: Array<{ id: string; isDeleted: boolean }>, kept: string[]) => {
    const found = new Map(rows.map((r) => [r.id, r]));
    return [...new Set(ids ?? [])].some((id) => !found.has(id) || (found.get(id)!.isDeleted && !kept.includes(id)));
  };
  if (allowanceIds?.length) {
    const rows = await prisma.allowance.findMany({ where: { id: { in: allowanceIds }, companyId }, select: { id: true, isDeleted: true } });
    if (refused(allowanceIds, rows, linked.allowanceIds)) return "Allowance not found";
  }
  if (deductionIds?.length) {
    const rows = await prisma.deduction.findMany({ where: { id: { in: deductionIds }, companyId }, select: { id: true, isDeleted: true } });
    if (refused(deductionIds, rows, linked.deductionIds)) return "Deduction not found";
  }
  return null;
}

async function syncJunctions(
  companyId: string,
  structureId: string,
  allowanceIds: string[],
  deductionIds: string[],
) {
  await prisma.salaryStructureAllowance.deleteMany({
    where: { salaryStructureId: structureId },
  });
  await prisma.salaryStructureDeduction.deleteMany({
    where: { salaryStructureId: structureId },
  });

  if (allowanceIds.length) {
    await prisma.salaryStructureAllowance.createMany({
      data: allowanceIds.map((allowanceId) =>
        withAddedCompanyId({ salaryStructureId: structureId, allowanceId }, companyId),
      ),
    });
  }
  if (deductionIds.length) {
    await prisma.salaryStructureDeduction.createMany({
      data: deductionIds.map((deductionId) =>
        withAddedCompanyId({ salaryStructureId: structureId, deductionId }, companyId),
      ),
    });
  }
}

export const listSalaryStructures = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const includeInactive = req.query.includeInactive === "true";
    const rows = await prisma.salaryStructure.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...(includeInactive ? {} : { isActive: true }),
      },
      include: structureInclude,
      orderBy: { effectiveFrom: "desc" },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing salary structures:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to list salary structures" });
  }
};

export const getSalaryStructureById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const row = await prisma.salaryStructure.findFirst({
      where: { id: req.params.structureId, companyId, isDeleted: false },
      include: structureInclude,
    });
    if (!row) {
      return res
        .status(404)
        .json({ success: false, error: "Salary structure not found" });
    }

    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    logger.error("Error fetching salary structure:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch salary structure" });
  }
};

export const createSalaryStructure = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = salaryStructureCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const employee = await prisma.employee.findFirst({
      where: {
        id: parsed.data.employeeId,
        companyId,
        isDeleted: false,
      },
    });
    if (!employee) {
      return res
        .status(404)
        .json({ success: false, error: "Staff member not found" });
    }

    const foreignPart = await foreignPartsRefusal(companyId, parsed.data.allowanceIds, parsed.data.deductionIds);
    if (foreignPart) {
      return res.status(404).json({ success: false, error: foreignPart });
    }

    const grossSalary = await computeGross(
      companyId,
      parsed.data.basicSalary,
      parsed.data.allowanceIds,
    );

    const created = await prisma.salaryStructure.create({
      data: {
        companyId,
        employeeId: parsed.data.employeeId,
        basicSalary: parsed.data.basicSalary,
        grossSalary,
        effectiveFrom: parsed.data.effectiveFrom,
        effectiveTo: parsed.data.effectiveTo ?? null,
        notes: parsed.data.notes,
        isActive: parsed.data.isActive ?? true,
      },
    });

    await syncJunctions(
      companyId,
      created.id,
      parsed.data.allowanceIds,
      parsed.data.deductionIds,
    );

    const full = await prisma.salaryStructure.findUnique({
      where: { id: created.id },
      include: structureInclude,
    });

    return res.status(201).json({
      success: true,
      data: full,
      message: "Salary structure created",
    });
  } catch (error) {
    logger.error("Error creating salary structure:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to create salary structure" });
  }
};

export const updateSalaryStructure = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = salaryStructureUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.salaryStructure.findFirst({
      where: { id: req.params.structureId, companyId, isDeleted: false },
      include: {
        allowances: true,
        deductions: true,
      },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Salary structure not found" });
    }

    if (parsed.data.employeeId && parsed.data.employeeId !== existing.employeeId) {
      const employee = await prisma.employee.findFirst({
        where: { id: parsed.data.employeeId, companyId, isDeleted: false },
        select: { id: true },
      });
      if (!employee) {
        return res
          .status(404)
          .json({ success: false, error: "Staff member not found" });
      }
    }

    const foreignPart = await foreignPartsRefusal(companyId, parsed.data.allowanceIds, parsed.data.deductionIds, {
      allowanceIds: existing.allowances.map((a) => a.allowanceId),
      deductionIds: existing.deductions.map((d) => d.deductionId),
    });
    if (foreignPart) {
      return res.status(404).json({ success: false, error: foreignPart });
    }

    const allowanceIds =
      parsed.data.allowanceIds ??
      existing.allowances.map((a) => a.allowanceId);
    const deductionIds =
      parsed.data.deductionIds ??
      existing.deductions.map((d) => d.deductionId);
    const basicSalary = parsed.data.basicSalary ?? existing.basicSalary;
    const grossSalary = await computeGross(
      companyId,
      basicSalary,
      allowanceIds,
    );

    const updated = await prisma.salaryStructure.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.employeeId
          ? { employeeId: parsed.data.employeeId }
          : {}),
        basicSalary,
        grossSalary,
        ...(parsed.data.effectiveFrom !== undefined
          ? { effectiveFrom: parsed.data.effectiveFrom }
          : {}),
        ...(parsed.data.effectiveTo !== undefined
          ? { effectiveTo: parsed.data.effectiveTo }
          : {}),
        ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
        ...(parsed.data.isActive !== undefined
          ? { isActive: parsed.data.isActive }
          : {}),
      },
    });

    if (
      parsed.data.allowanceIds !== undefined ||
      parsed.data.deductionIds !== undefined
    ) {
      await syncJunctions(companyId, updated.id, allowanceIds, deductionIds);
    } else if (parsed.data.basicSalary !== undefined) {
      await prisma.salaryStructure.update({
        where: { id: updated.id },
        data: { grossSalary },
      });
    }

    const full = await prisma.salaryStructure.findUnique({
      where: { id: updated.id },
      include: structureInclude,
    });

    return res.status(200).json({
      success: true,
      data: full,
      message: "Salary structure updated",
    });
  } catch (error) {
    logger.error("Error updating salary structure:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to update salary structure" });
  }
};

export const deleteSalaryStructure = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.salaryStructure.findFirst({
      where: { id: req.params.structureId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Salary structure not found" });
    }

    await prisma.salaryStructure.update({
      where: { id: existing.id },
      data: { isDeleted: true, isActive: false },
    });

    return res
      .status(200)
      .json({ success: true, message: "Salary structure deleted" });
  } catch (error) {
    logger.error("Error deleting salary structure:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to delete salary structure" });
  }
};
