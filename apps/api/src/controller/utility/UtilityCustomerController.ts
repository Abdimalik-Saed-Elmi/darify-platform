import { Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import type { AuthRequest } from "@/middlewares/auth";
import {
  utilityCustomerUpdateSchema,
} from "@/validation/utility/UtilityValidation";
import { resolveUtilityContext } from "./utility.helpers";
import {
  getCustomerPreviousBalance,
  getCustomerPreviousReading,
} from "@/services/utility/utility-bill.service";

const customerSelect = {
  id: true,
  houseNo: true,
  customerName: true,
  area: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  tenantId: true,
  unitId: true,
  buildingId: true,
  tenant: {
    select: { id: true, displayName: true, contactPhone: true },
  },
  unit: {
    select: {
      id: true,
      unitNumber: true,
      building: { select: { id: true, name: true } },
    },
  },
  building: { select: { id: true, name: true } },
  _count: { select: { bills: true } },
} as const;

/** GET /api/v1/utility/customers */
export const listUtilityCustomers = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const search = String(req.query.search ?? "").trim();

    const customers = await prisma.utilityCustomer.findMany({
      where: {
        utilityCompanyId: ctx.utilityCompanyId,
        isDeleted: false,
        ...(search
          ? {
              OR: [
                { houseNo: { contains: search, mode: "insensitive" } },
                { customerName: { contains: search, mode: "insensitive" } },
                { area: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: { houseNo: "asc" },
      select: customerSelect,
    });

    return res.status(200).json({ success: true, data: customers });
  } catch (error) {
    logger.error("List utility customers error:", error);
    return res.status(500).json({ success: false, error: "Failed to list customers" });
  }
};

/** GET /api/v1/utility/customers/:customerId */
export const getUtilityCustomer = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const customer = await prisma.utilityCustomer.findFirst({
      where: {
        id: req.params.customerId,
        utilityCompanyId: ctx.utilityCompanyId,
        isDeleted: false,
      },
      select: {
        ...customerSelect,
        bills: {
          orderBy: { issueDate: "desc" },
          take: 20,
          select: {
            id: true,
            billNumber: true,
            totalAmount: true,
            status: true,
            issueDate: true,
            currentReading: true,
          },
        },
      },
    });

    if (!customer) {
      return res.status(404).json({ success: false, error: "Customer not found" });
    }

    const [previousReading, previousBalance] = await Promise.all([
      getCustomerPreviousReading(customer.id),
      getCustomerPreviousBalance(customer.id),
    ]);

    return res.status(200).json({
      success: true,
      data: { ...customer, previousReading, previousBalance },
    });
  } catch (error) {
    logger.error("Get utility customer error:", error);
    return res.status(500).json({ success: false, error: "Failed to load customer" });
  }
};

/** GET /api/v1/utility/customers/:customerId/billing-context */
export const getCustomerBillingContext = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const customer = await prisma.utilityCustomer.findFirst({
      where: {
        id: req.params.customerId,
        utilityCompanyId: ctx.utilityCompanyId,
        isDeleted: false,
      },
      select: customerSelect,
    });

    if (!customer) {
      return res.status(404).json({ success: false, error: "Customer not found" });
    }

    const [previousReading, previousBalance] = await Promise.all([
      getCustomerPreviousReading(customer.id),
      getCustomerPreviousBalance(customer.id),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        customer,
        previousReading,
        previousBalance,
        ratePerUnit: ctx.utilityCompany.ratePerUnit ?? 0,
        unitLabel: ctx.utilityCompany.unitLabel,
      },
    });
  } catch (error) {
    logger.error("Get customer billing context error:", error);
    return res.status(500).json({ success: false, error: "Failed to load billing context" });
  }
};

/** PUT /api/v1/utility/customers/:customerId */
export const updateUtilityCustomer = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const parsed = utilityCustomerUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Validation failed",
        details: parsed.error.format(),
      });
    }

    const existing = await prisma.utilityCustomer.findFirst({
      where: {
        id: req.params.customerId,
        utilityCompanyId: ctx.utilityCompanyId,
        isDeleted: false,
      },
    });
    if (!existing) {
      return res.status(404).json({ success: false, error: "Customer not found" });
    }

    if (parsed.data.houseNo && parsed.data.houseNo !== existing.houseNo) {
      const duplicate = await prisma.utilityCustomer.findFirst({
        where: {
          utilityCompanyId: ctx.utilityCompanyId,
          houseNo: parsed.data.houseNo,
          isDeleted: false,
          NOT: { id: existing.id },
        },
      });
      if (duplicate) {
        return res.status(409).json({
          success: false,
          error: "House number already exists",
        });
      }
    }

    const updated = await prisma.utilityCustomer.update({
      where: { id: existing.id },
      data: parsed.data,
      select: customerSelect,
    });

    return res.status(200).json({ success: true, data: updated });
  } catch (error) {
    logger.error("Update utility customer error:", error);
    return res.status(500).json({ success: false, error: "Failed to update customer" });
  }
};

/** DELETE /api/v1/utility/customers/:customerId */
export const deleteUtilityCustomer = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const existing = await prisma.utilityCustomer.findFirst({
      where: {
        id: req.params.customerId,
        utilityCompanyId: ctx.utilityCompanyId,
        isDeleted: false,
      },
    });
    if (!existing) {
      return res.status(404).json({ success: false, error: "Customer not found" });
    }

    await prisma.utilityCustomer.update({
      where: { id: existing.id },
      data: { isDeleted: true, isActive: false },
    });

    return res.status(200).json({ success: true, message: "Customer deleted" });
  } catch (error) {
    logger.error("Delete utility customer error:", error);
    return res.status(500).json({ success: false, error: "Failed to delete customer" });
  }
};
