import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  deductionCreateSchema,
  deductionUpdateSchema,
} from "@/validation/admin/hrm/HrmValidation";
import {
  hasDuplicateCompanyCode,
  withOptionalCode,
} from "@/utils/validators";

export const listDeductions = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const includeInactive = req.query.includeInactive === "true";
    const rows = await prisma.deduction.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: { name: "asc" },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing deductions:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to list deductions" });
  }
};

export const getDeductionById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const row = await prisma.deduction.findFirst({
      where: { id: req.params.deductionId, companyId, isDeleted: false },
    });
    if (!row) {
      return res
        .status(404)
        .json({ success: false, error: "Deduction not found" });
    }

    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    logger.error("Error fetching deduction:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch deduction" });
  }
};

export const createDeduction = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = deductionCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const data = withOptionalCode(parsed.data);
    if (await hasDuplicateCompanyCode(prisma.deduction, companyId, data.code)) {
      return res.status(409).json({
        success: false,
        error: "A deduction with this code already exists",
      });
    }

    const created = await prisma.deduction.create({
      data: { companyId, ...data },
    });

    return res
      .status(201)
      .json({ success: true, data: created, message: "Deduction created" });
  } catch (error) {
    logger.error("Error creating deduction:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to create deduction" });
  }
};

export const updateDeduction = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = deductionUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.deduction.findFirst({
      where: { id: req.params.deductionId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Deduction not found" });
    }

    const data = withOptionalCode(parsed.data);
    if (
      await hasDuplicateCompanyCode(
        prisma.deduction,
        companyId,
        data.code,
        existing.id,
      )
    ) {
      return res.status(409).json({
        success: false,
        error: "A deduction with this code already exists",
      });
    }

    const updated = await prisma.deduction.update({
      where: { id: existing.id },
      data,
    });

    return res
      .status(200)
      .json({ success: true, data: updated, message: "Deduction updated" });
  } catch (error) {
    logger.error("Error updating deduction:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to update deduction" });
  }
};

export const deleteDeduction = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.deduction.findFirst({
      where: { id: req.params.deductionId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Deduction not found" });
    }

    await prisma.deduction.update({
      where: { id: existing.id },
      data: { isDeleted: true, isActive: false },
    });

    return res.status(200).json({ success: true, message: "Deduction deleted" });
  } catch (error) {
    logger.error("Error deleting deduction:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to delete deduction" });
  }
};
