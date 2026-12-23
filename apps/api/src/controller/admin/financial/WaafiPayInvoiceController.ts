import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { waafiPayInvoiceSchema, waafiPaySettleSchema } from "@/validation/waafipay/WaafiPayValidation";
import {
  WaafiPayInvoiceError,
  cancelWaafiPayTransaction,
  getWaafiPayTransactionStatus,
  initiateInvoiceWaafiPayment,
  isWaafiPayConfigured,
  settleWaafiPayTransaction,
} from "@/services/financial/waafi-invoice-payment.service";
import { getUserFriendlyWaafiMessage } from "@/services/waafipay.service";
import { denyIfManagerBuildingDenied, denyIfManagerInvoiceDenied } from "@/utils/manager-scope";

/**
 * SECURITY #124: the Building a WaafiPay transaction of this Company and Invoice belongs to; null when there is no
 * such transaction. Read before the service, which may settle the transaction while it reads it.
 */
async function transactionBuilding(companyId: string, invoiceId: string, referenceId: string) {
  const tx = await prisma.waafiPayTransaction.findUnique({
    where: { referenceId },
    select: { companyId: true, invoiceId: true },
  });
  if (!tx || tx.companyId !== companyId || tx.invoiceId !== invoiceId) return null;
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, companyId },
    select: { buildingId: true, unit: { select: { buildingId: true } } },
  });
  return { buildingId: invoice?.buildingId ?? invoice?.unit?.buildingId };
}

/** POST /api/v1/admin/financial/invoices/:invoiceId/pay-waafi */
export const adminPayInvoiceWaafi = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = waafiPayInvoiceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const invoice = await prisma.invoice.findFirst({
      where: {
        id: req.params.invoiceId,
        companyId,
        isDeleted: false,
      },
    });

    if (!invoice) {
      return res.status(404).json({ success: false, error: "Invoice not found" });
    }

    if (await denyIfManagerInvoiceDenied(req, res, companyId, invoice.id)) return;

    const result = await initiateInvoiceWaafiPayment({
      companyId,
      invoiceId: invoice.id,
      tenantId: invoice.tenantId,
      phone: parsed.data.phone,
      amount: parsed.data.amount,
      initiatedByUserId: (req as { user?: { id?: string } }).user?.id,
    });

    return res.status(200).json({
      success:
        result.status === "COMPLETED" ||
        result.status === "PROCESSING" ||
        result.status === "PENDING",
      data: {
        ...result,
        userMessage: getUserFriendlyWaafiMessage(
          result.responseCode,
          result.responseMsg,
        ),
      },
      message:
        result.status === "COMPLETED"
          ? "Payment collected successfully"
          : result.status === "PROCESSING" || result.status === "PENDING"
            ? "Payment initiated — tenant must approve on their phone"
            : getUserFriendlyWaafiMessage(result.responseCode, result.responseMsg),
    });
  } catch (error) {
    if (error instanceof WaafiPayInvoiceError) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
        data: error.data,
      });
    }
    logger.error("adminPayInvoiceWaafi", error);
    return res.status(500).json({ success: false, error: "Failed to initiate payment" });
  }
};

/** GET /api/v1/admin/financial/invoices/:invoiceId/waafi-status/:referenceId */
export const adminGetWaafiPaymentStatus = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    // Whose payment it is comes first, for everyone: reading a status settles the attempt (an approval nobody has read yet
    // is recorded as a payment), so a reference of another Company, or of another Invoice, must never reach the service.
    const found = await transactionBuilding(companyId, req.params.invoiceId, req.params.referenceId);
    if (!found) {
      return res.status(404).json({ success: false, error: "Payment not found" });
    }
    if (req.managerScope && denyIfManagerBuildingDenied(req, res, found.buildingId)) return;

    const tx = await getWaafiPayTransactionStatus(req.params.referenceId);
    if (!tx || tx.companyId !== companyId || tx.invoiceId !== req.params.invoiceId) {
      return res.status(404).json({ success: false, error: "Payment not found" });
    }

    return res.status(200).json({ success: true, data: tx });
  } catch (error) {
    logger.error("adminGetWaafiPaymentStatus", error);
    return res.status(500).json({ success: false, error: "Failed to check payment status" });
  }
};

/** POST /api/v1/admin/financial/invoices/:invoiceId/waafi-cancel/:referenceId */
export const adminCancelWaafiPayment = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    if (req.managerScope) {
      // No such transaction: the service answers its own 404, before it writes anything.
      const found = await transactionBuilding(companyId, req.params.invoiceId, req.params.referenceId);
      if (found && denyIfManagerBuildingDenied(req, res, found.buildingId)) return;
    }

    const result = await cancelWaafiPayTransaction({
      companyId,
      invoiceId: req.params.invoiceId,
      referenceId: req.params.referenceId,
    });

    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    if (error instanceof WaafiPayInvoiceError) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
        // Round 3: whether a cancel can be offered at all (false while WaafiPay has not answered).
        data: error.data,
      });
    }
    logger.error("adminCancelWaafiPayment", error);
    return res.status(500).json({ success: false, error: "Failed to cancel payment" });
  }
};

/**
 * POST /api/v1/admin/financial/invoices/:invoiceId/waafi-settle/:referenceId (round 2): settle with WaafiPay a payment or
 * a refund whose outcome is not known. Administrators only: the router serves the manager's mount too, so the API
 * refuses a manager here, whatever the web shows.
 */
export const adminSettleWaafiPayment = async (req: Request, res: Response) => {
  try {
    const user = (req as { user?: { id?: string; name?: string; email?: string; role?: string } }).user;
    if (req.managerScope || user?.role !== "ADMIN" || !user.id) {
      return res.status(403).json({ success: false, error: "Only an administrator can settle a payment with WaafiPay" });
    }
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = waafiPaySettleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }

    const result = await settleWaafiPayTransaction({
      companyId,
      invoiceId: req.params.invoiceId,
      referenceId: req.params.referenceId,
      ...parsed.data,
      by: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    if (error instanceof WaafiPayInvoiceError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    logger.error("adminSettleWaafiPayment", error);
    return res.status(500).json({ success: false, error: "Failed to settle the payment" });
  }
};

/** GET /api/v1/admin/financial/waafipay/availability */
export const getWaafiPayAvailability = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const available = await isWaafiPayConfigured(companyId);
    return res.status(200).json({ success: true, data: { available } });
  } catch (error) {
    logger.error("getWaafiPayAvailability", error);
    return res.status(500).json({ success: false, error: "Failed to check WaafiPay" });
  }
};
