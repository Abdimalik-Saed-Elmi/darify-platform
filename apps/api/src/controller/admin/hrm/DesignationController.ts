import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  designationCreateSchema,
  designationUpdateSchema,
} from "@/validation/admin/hrm/HrmValidation";
import {
  hasDuplicateCompanyCode,
  withOptionalCode,
} from "@/utils/validators";

export const listDesignations = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const includeInactive = req.query.includeInactive === "true";
    const rows = await prisma.designation.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: { name: "asc" },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing designations:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to list designations" });
  }
};

export const getDesignationById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const row = await prisma.designation.findFirst({
      where: { id: req.params.designationId, companyId, isDeleted: false },
    });
    if (!row) {
      return res
        .status(404)
        .json({ success: false, error: "Designation not found" });
    }

    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    logger.error("Error fetching designation:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch designation" });
  }
};

export const createDesignation = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = designationCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const data = withOptionalCode(parsed.data);
    if (await hasDuplicateCompanyCode(prisma.designation, companyId, data.code)) {
      return res.status(409).json({
        success: false,
        error: "A designation with this code already exists",
      });
    }

    const created = await prisma.designation.create({
      data: { companyId, ...data },
    });

    return res
      .status(201)
      .json({ success: true, data: created, message: "Designation created" });
  } catch (error) {
    logger.error("Error creating designation:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to create designation" });
  }
};

export const updateDesignation = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = designationUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.designation.findFirst({
      where: { id: req.params.designationId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Designation not found" });
    }

    const data = withOptionalCode(parsed.data);
    if (
      await hasDuplicateCompanyCode(
        prisma.designation,
        companyId,
        data.code,
        existing.id,
      )
    ) {
      return res.status(409).json({
        success: false,
        error: "A designation with this code already exists",
      });
    }

    const updated = await prisma.designation.update({
      where: { id: existing.id },
      data,
    });

    return res
      .status(200)
      .json({ success: true, data: updated, message: "Designation updated" });
  } catch (error) {
    logger.error("Error updating designation:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to update designation" });
  }
};

export const deleteDesignation = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.designation.findFirst({
      where: { id: req.params.designationId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Designation not found" });
    }

    await prisma.designation.update({
      where: { id: existing.id },
      data: { isDeleted: true, isActive: false },
    });

    return res.status(200).json({ success: true, message: "Designation deleted" });
  } catch (error) {
    logger.error("Error deleting designation:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to delete designation" });
  }
};
