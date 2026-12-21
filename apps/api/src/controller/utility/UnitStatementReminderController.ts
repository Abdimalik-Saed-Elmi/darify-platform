import { Response } from "express";
import logger from "@/utils/logger";
import type { AuthRequest } from "@/middlewares/auth";
import { resolveUtilityContext } from "./utility.helpers";
import { unitPendingStatementSendSchema } from "@/validation/utility/UtilityValidation";
import {
  getUnitStatementReminderContext,
  sendUnitPendingStatement,
} from "@/services/utility/utility-unit-statement-reminder.service";
import { UtilityDeliveryRefused } from "@/services/utility/utility-bill-reminder.service";

/** GET /api/v1/utility/units/:unitId/statement-reminder-context */
export const getUnitStatementReminderContextHandler = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const unitId = String(req.params.unitId ?? "").trim();
    if (!unitId) {
      return res.status(400).json({ success: false, error: "Unit id is required" });
    }

    const context = await getUnitStatementReminderContext(
      ctx.utilityCompanyId,
      ctx.parentCompanyId,
      unitId,
      ctx.assignedUtilityCompanyIds,
    );

    if (!context) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }

    return res.status(200).json({ success: true, data: context });
  } catch (error) {
    logger.error("Get unit statement reminder context error:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to load reminder context" });
  }
};

/** POST /api/v1/utility/units/:unitId/send-pending-statement */
export const sendUnitPendingStatementHandler = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const unitId = String(req.params.unitId ?? "").trim();
    if (!unitId) {
      return res.status(400).json({ success: false, error: "Unit id is required" });
    }

    const parsed = unitPendingStatementSendSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Validation failed",
        details: parsed.error.format(),
      });
    }

    const { results } = await sendUnitPendingStatement({
      utilityCompanyId: ctx.utilityCompanyId,
      parentCompanyId: ctx.parentCompanyId,
      unitId,
      assignedUtilityCompanyIds: ctx.assignedUtilityCompanyIds,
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
              `Utility-Statement-${unitId}.pdf`,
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
      message: "Statement reminder sent",
    });
  } catch (error) {
    // Out of the provider's scope, nothing unpaid, or an attachment that is not a PDF: refused, not a fault.
    if (error instanceof UtilityDeliveryRefused) {
      return res.status(error.status).json({ success: false, error: error.message });
    }
    logger.error("Send unit pending statement error:", error);
    return res.status(500).json({ success: false, error: "Failed to send statement reminder" });
  }
};
