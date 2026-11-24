import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  paymentMethodCreateSchema,
  paymentMethodUpdateSchema,
} from "@/validation/admin/financial/FinancialValidation";

export const listPaymentMethods = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const includeInactive = req.query.includeInactive === "true";
    const rows = await prisma.paymentMethod.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: { name: "asc" },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing payment methods:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to list payment methods" });
  }
};

export const createPaymentMethod = async (req: Request, res: Response) => {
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

    const created = await prisma.paymentMethod.create({
      data: { companyId, ...parsed.data },
    });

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
};

export const updatePaymentMethod = async (req: Request, res: Response) => {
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

    const existing = await prisma.paymentMethod.findFirst({
      where: { id: req.params.methodId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Payment method not found" });
    }

    const updated = await prisma.paymentMethod.update({
      where: { id: existing.id },
      data: parsed.data,
    });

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
};

export const deletePaymentMethod = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.paymentMethod.findFirst({
      where: { id: req.params.methodId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, error: "Payment method not found" });
    }

    await prisma.paymentMethod.update({
      where: { id: existing.id },
      data: { isDeleted: true, isActive: false },
    });

    return res.status(200).json({ success: true, message: "Payment method deleted" });
  } catch (error) {
    logger.error("Error deleting payment method:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to delete payment method" });
  }
};
