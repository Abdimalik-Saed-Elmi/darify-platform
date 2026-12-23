import { Controller, Delete, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { applyManagerBuildingId, denyIfManagerBuildingDenied } from "./manager-building-scope";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import { bulkInvoicePreviewQuerySchema, invoiceListQuerySchema, invoiceSendReminderSchema } from "@/validation/admin/financial/FinancialValidation";
import type { AuthRequest } from "@/types/authTypes";
import { INVOICE_REGISTER, type BuildingScope, type InvoiceRegister } from "../application/invoice-register";
import {
  INVOICE_BULK_PREVIEW_ROUTES,
  INVOICE_BY_ID_ROUTES,
  INVOICE_CANCEL_ROUTES,
  INVOICE_KPIS_ROUTES,
  INVOICE_REMINDER_CONTEXT_ROUTES,
  INVOICE_SEND_REMINDER_ROUTES,
  INVOICES_ROUTES,
} from "./invoices.routes";

const both = (r: { admin: string; manager: string }) => [r.admin, r.manager];

/**
 * PM'S INVOICES ON NESTJS (issue #222, P3 M02), on the admin and the manager mount. The composition root
 * (src/routes/nest/binders/invoices.ts) runs each mount's legacy chain and the Property Management write gate first, so
 * each handler starts where its Express handler started (InvoiceController.ts at the pinned ref) and keeps its order of
 * checks and its answers. invoices.routes.ts names what stays on Express, and why.
 *
 * The fixed paths are registered before /:invoiceId, as Financial.Routes.ts registered them.
 */
@Controller()
export class InvoicesController {
  constructor(@Inject(INVOICE_REGISTER) private readonly invoices: InvoiceRegister) {}

  /** #124: answers the 403 for a manager whose Buildings do not hold the Invoice; no such Invoice is left to the 404. */
  private async refusedByBuilding(req: Request, res: Response, companyId: string): Promise<boolean> {
    if (!req.managerScope) return false;
    const place = await this.invoices.placeOf(companyId, req.params.invoiceId);
    return !!place && denyIfManagerBuildingDenied(req, res, place.buildingId);
  }

  @Get(both(INVOICE_KPIS_ROUTES))
  async getInvoiceKpis(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const scope: BuildingScope = {};
      if (!applyManagerBuildingId(req, res, scope)) return;

      const kpis = await this.invoices.kpis(companyId, scope);
      return res.status(200).json({ success: true, data: kpis });
    } catch (error) {
      logger.error("Error fetching invoice KPIs:", error);
      return res.status(500).json({ success: false, error: "Failed to fetch KPIs" });
    }
  }

  @Get(both(INVOICES_ROUTES))
  async listInvoices(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = invoiceListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
      }

      const { buildingId, ...query } = parsed.data;
      const scope: BuildingScope = {};
      if (!applyManagerBuildingId(req, res, scope, buildingId)) return;

      const { data, totalItems } = await this.invoices.list(companyId, query, scope);
      const { page, limit } = query;
      return res.status(200).json({
        success: true,
        data,
        pagination: { page, limit, totalItems, totalPages: Math.max(Math.ceil(totalItems / limit), 1) },
      });
    } catch (error) {
      logger.error("Error listing invoices:", error);
      return res.status(500).json({ success: false, error: "Failed to list invoices" });
    }
  }

  @Get(both(INVOICE_BULK_PREVIEW_ROUTES))
  async bulkInvoiceGeneratePreview(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = bulkInvoicePreviewQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
      }

      const { periodStart, periodEnd, utilitiesPeriod, utilitiesMonth, utilitiesPeriodStart, utilitiesPeriodEnd } = parsed.data;
      if (periodStart.getTime() >= periodEnd.getTime()) {
        return res.status(400).json({ success: false, error: "periodEnd must be after periodStart" });
      }

      const data = await this.invoices.bulkPreview(companyId, periodStart, periodEnd, req.managerScope?.buildingIds, {
        mode: utilitiesPeriod,
        utilitiesMonth,
        utilitiesPeriodStart,
        utilitiesPeriodEnd,
      });
      return res.status(200).json({ success: true, data });
    } catch (error) {
      logger.error("Error fetching bulk invoice preview:", error);
      return res.status(500).json({ success: false, error: "Failed to fetch preview" });
    }
  }

  @Get(both(INVOICE_REMINDER_CONTEXT_ROUTES))
  async getInvoiceReminderContext(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      if (await this.refusedByBuilding(req, res, companyId)) return;

      const context = await this.invoices.reminderContext(companyId, req.params.invoiceId);
      if (!context) {
        return res.status(404).json({ success: false, error: "Invoice not found" });
      }
      return res.status(200).json({ success: true, data: context });
    } catch (error) {
      logger.error("Error fetching invoice reminder context:", error);
      return res.status(500).json({ success: false, error: "Failed to fetch reminder context" });
    }
  }

  @Post(both(INVOICE_SEND_REMINDER_ROUTES))
  async sendInvoiceReminder(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = invoiceSendReminderSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
      }

      if (await this.refusedByBuilding(req, res, companyId)) return;

      const { channels, toPhone, toEmail, attachPdf, pdf, messages } = parsed.data;
      const { results, reminderId } = await this.invoices.sendReminder({
        companyId,
        invoiceId: req.params.invoiceId,
        sentByUserId: (req as AuthRequest).user?.id,
        channels,
        toPhone,
        toEmail,
        attachPdf,
        pdf: pdf ? { base64: pdf.base64, filename: pdf.filename || `Invoice-${req.params.invoiceId}.pdf` } : undefined,
        messages,
      });

      const allFailed = results.every((r) => !r.success);
      const anySuccess = results.some((r) => r.success);
      return res.status(allFailed ? 422 : 200).json({
        success: anySuccess,
        data: { results, reminderId },
        message: anySuccess ? "Reminder sent" : "All selected channels failed to send",
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to send reminder";
      logger.error("Error sending invoice reminder:", error);
      return res.status(msg.includes("not found") ? 404 : 400).json({ success: false, error: msg });
    }
  }

  @Post(both(INVOICE_CANCEL_ROUTES))
  async cancelInvoice(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const existing = await this.invoices.live(companyId, req.params.invoiceId);
      if (!existing) {
        return res.status(404).json({ success: false, error: "Invoice not found" });
      }
      if (denyIfManagerBuildingDenied(req, res, existing.buildingId)) return;

      // A cancellation says why (the owner, 16 November 2026): required, forward-only, no past reversal is rewritten.
      const rawReason =
        (req.body && typeof req.body.reason === "string" ? req.body.reason : undefined) ??
        (typeof req.query.reason === "string" ? req.query.reason : "");
      const reason = rawReason.trim();
      if (!reason) {
        return res.status(400).json({
          success: false,
          error: "Give a reason for cancelling this invoice",
          code: "REASON_REQUIRED",
        });
      }

      const updated = await this.invoices.cancel(companyId, existing.id, reason, (req as AuthRequest).user?.id);
      return res.status(200).json({ success: true, data: updated, message: "Invoice cancelled" });
    } catch (error) {
      const ruleError = cashAndBankRuleMessage(error);
      if (ruleError) return res.status(400).json({ success: false, error: ruleError });
      logger.error("Error cancelling invoice:", error);
      return res.status(500).json({ success: false, error: "Failed to cancel invoice" });
    }
  }

  @Get(both(INVOICE_BY_ID_ROUTES))
  async getInvoiceById(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const found = await this.invoices.detail(companyId, req.params.invoiceId);
      if (!found) {
        return res.status(404).json({ success: false, error: "Invoice not found" });
      }
      if (denyIfManagerBuildingDenied(req, res, found.buildingId)) return;

      return res.status(200).json({ success: true, data: found.data });
    } catch (error) {
      logger.error("Error fetching invoice:", error);
      return res.status(500).json({ success: false, error: "Failed to fetch invoice" });
    }
  }

  /** Always refused: an Invoice is cancelled, never deleted, so its number is never free to be issued again. */
  @Delete(both(INVOICE_BY_ID_ROUTES))
  async deleteInvoice(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const existing = await this.invoices.live(companyId, req.params.invoiceId);
      if (!existing) {
        return res.status(404).json({ success: false, error: "Invoice not found" });
      }
      if (denyIfManagerBuildingDenied(req, res, existing.buildingId)) return;

      return res.status(409).json({
        success: false,
        code: "INVOICE_DELETE_NOT_ALLOWED",
        error: `Invoices can't be deleted. Cancel ${existing.invoiceNumber} instead (cancel its payments first): it stays listed as Cancelled.`,
      });
    } catch (error) {
      logger.error("Error refusing invoice delete:", error);
      return res.status(500).json({ success: false, error: "Failed to process the request" });
    }
  }
}
