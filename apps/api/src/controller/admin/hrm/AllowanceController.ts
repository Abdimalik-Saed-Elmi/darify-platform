import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  allowanceCreateSchema,
  allowanceUpdateSchema,
} from "@/validation/admin/hrm/HrmValidation";
import {
  hasDuplicateCompanyCode,
  withOptionalCode,
} from "@/utils/validators";

export const listAllowances = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const includeInactive = req.query.includeInactive === "true";
    const rows = await prisma.allowance.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: { name: "asc" },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing allowances:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to list allowances" });
  }
};

export const getAllowanceById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const row = await prisma.allowance.findFirst({
      where: { id: req.params.allowanceId, companyId, isDeleted: false },
    });
    if (!row) {
      return res
        .status(404)
        .json({ success: false, error: "Allowance not found" });
    }

    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    logger.error("Error fetching allowance:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch allowance" });
  }
};

export const createAllowance = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = allowanceCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const data = withOptionalCode(parsed.data);
    if (await hasDuplicateCompanyCode(prisma.allowance, companyId, data.code)) {
      return res.status(409).json({
        success: false,
        error: "An allowance with this code already exists",
      });
    }

    const created = await prisma.allowance.create({
      data: { companyId, ...data },
    });

    return res
      .status(201)
      .json({ success: true, data: created, message: "Allowance created" });
  } catch (error) {
    logger.error("Error creating allowance:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to create allowance" });
  }
};

export const updateAllowance = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = allowanceUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.allowance.findFirst({
      where: { id: req.params.allowanceId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Allowance not found" });
    }

    const data = withOptionalCode(parsed.data);
    if (
      await hasDuplicateCompanyCode(
        prisma.allowance,
        companyId,
        data.code,
        existing.id,
      )
    ) {
      return res.status(409).json({
        success: false,
        error: "An allowance with this code already exists",
      });
    }

    const updated = await prisma.allowance.update({
      where: { id: existing.id },
      data,
    });

    return res
      .status(200)
      .json({ success: true, data: updated, message: "Allowance updated" });
  } catch (error) {
    logger.error("Error updating allowance:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to update allowance" });
  }
};

export const deleteAllowance = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.allowance.findFirst({
      where: { id: req.params.allowanceId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Allowance not found" });
    }

    await prisma.allowance.update({
      where: { id: existing.id },
      data: { isDeleted: true, isActive: false },
    });

    return res.status(200).json({ success: true, message: "Allowance deleted" });
  } catch (error) {
    logger.error("Error deleting allowance:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to delete allowance" });
  }
};
