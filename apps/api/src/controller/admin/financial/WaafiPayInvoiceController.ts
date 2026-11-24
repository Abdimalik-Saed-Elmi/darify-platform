import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { waafiPayInvoiceSchema } from "@/validation/waafipay/WaafiPayValidation";
import {
  WaafiPayInvoiceError,
  cancelWaafiPayTransaction,
  getWaafiPayTransactionStatus,
  initiateInvoiceWaafiPayment,
  isWaafiPayConfigured,
} from "@/services/financial/waafi-invoice-payment.service";
import { getUserFriendlyWaafiMessage } from "@/services/waafipay.service";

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
      });
    }
    logger.error("adminCancelWaafiPayment", error);
    return res.status(500).json({ success: false, error: "Failed to cancel payment" });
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
