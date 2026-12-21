import { Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import type { AuthRequest } from "@/middlewares/auth";
import { resolveUtilityContext } from "./utility.helpers";
import { utilityBillSendReminderSchema } from "@/validation/utility/UtilityValidation";
import {
  getUtilityBillReminderContext,
  getUtilityBillSendContext,
  sendUtilityBillReminder,
  UtilityDeliveryRefused,
} from "@/services/utility/utility-bill-reminder.service";

/**
 * A bill of one of the login's providers, or null.
 *
 * The Building check applies to the Unit-keyed routes (pending-bills, statement-reminder-context,
 * send-pending-statement), in getUnitPendingUtilityStatement. It does not apply here: the routes keyed by the
 * provider's own bill - send-context, reminder-context and send-reminder here, and the bill send in
 * UtilityBillController, which scopes the bill the same way - concern that provider's own customer, so the bill is
 * reachable whichever Building its Unit is in.
 */
async function findAssignedBillScope(
  assignedIds: string[],
  billId: string,
) {
  return prisma.utilityBill.findFirst({
    where: {
      id: billId,
      utilityCompanyId: { in: assignedIds },
    },
    select: {
      utilityCompanyId: true,
      parentCompanyId: true,
    },
  });
}

/** GET /api/v1/utility/bills/:billId/send-context */
export const getUtilityBillSendContextHandler = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const bill = await findAssignedBillScope(
      ctx.assignedUtilityCompanyIds,
      req.params.billId,
    );
    if (!bill) {
      return res.status(404).json({ success: false, error: "Bill not found" });
    }

    const context = await getUtilityBillSendContext(
      bill.utilityCompanyId,
      bill.parentCompanyId,
      req.params.billId,
    );

    if (!context) {
      return res.status(404).json({ success: false, error: "Bill not found" });
    }

    return res.status(200).json({ success: true, data: context });
  } catch (error) {
    logger.error("Get utility bill send context error:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to load send context" });
  }
};

/** GET /api/v1/utility/bills/:billId/reminder-context */
export const getUtilityBillReminderContextHandler = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const bill = await findAssignedBillScope(
      ctx.assignedUtilityCompanyIds,
      req.params.billId,
    );
    if (!bill) {
      return res.status(404).json({ success: false, error: "Bill not found" });
    }

    const context = await getUtilityBillReminderContext(
      bill.utilityCompanyId,
      bill.parentCompanyId,
      req.params.billId,
    );

    if (!context) {
      return res.status(404).json({ success: false, error: "Bill not found" });
    }

    return res.status(200).json({ success: true, data: context });
  } catch (error) {
    logger.error("Get utility bill reminder context error:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to load reminder context" });
  }
};

/** POST /api/v1/utility/bills/:billId/send-reminder */
export const sendUtilityBillReminderHandler = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const parsed = utilityBillSendReminderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Validation failed",
        details: parsed.error.format(),
      });
    }

    const bill = await findAssignedBillScope(
      ctx.assignedUtilityCompanyIds,
      req.params.billId,
    );
    if (!bill) {
      return res.status(404).json({ success: false, error: "Bill not found" });
    }

    const { results } = await sendUtilityBillReminder({
      utilityCompanyId: bill.utilityCompanyId,
      parentCompanyId: bill.parentCompanyId,
      billId: req.params.billId,
      sentByUserId: ctx.userId,
      channels: parsed.data.channels,
      toPhone: parsed.data.toPhone,
      toEmail: parsed.data.toEmail,
      attachPdf: parsed.data.attachPdf,
      pdf: parsed.data.pdf
        ? {
            base64: parsed.data.pdf.base64,
            filename:
              parsed.data.pdf.filename ||
              `Bill-${req.params.billId}.pdf`,
          }
        : undefined,
      messages: parsed.data.messages,
    });

    const anySuccess = results.some((r) => r.success);
    if (!anySuccess) {
      return res.status(400).json({
        success: false,
        error: results.map((r) => `${r.channel}: ${r.error}`).join("; "),
        data: { results },
      });
    }

    return res.status(200).json({
      success: true,
      data: { results },
      message: "Reminder sent",
    });
  } catch (error) {
    // A bill not in a state to remind of, or an attachment that is not a PDF: the sender's to act on, not a fault.
    if (error instanceof UtilityDeliveryRefused) {
      return res.status(error.status).json({ success: false, error: error.message });
    }
    logger.error("Send utility bill reminder error:", error);
    return res.status(500).json({ success: false, error: "Failed to send reminder" });
  }
};
