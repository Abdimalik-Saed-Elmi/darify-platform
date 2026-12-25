import { Controller, Get, Inject, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { documentFieldsSent, documentContextForManager, publicDocumentSettings, type PrintedContext } from "@/platform/document-look";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { DOCUMENT_SETTINGS, type DocumentSettingsPort } from "../application/company-settings-b";
import { DOCUMENT_CONTEXT_ROUTE, DOCUMENT_SETTINGS_ROUTE, MANAGER_DOCUMENT_CONTEXT_ROUTE } from "./company-settings.routes";

/**
 * THE LOOK OF A COMPANY'S DOCUMENTS ON NESTJS (issue #233, P2-19), which PdfSettingsController.ts served on Express: each
 * handler transcribed (Phase 2 preserves Express behaviour). The fields and their refusals are document-look.ts's.
 */
@Controller()
export class DocumentSettingsController {
  constructor(@Inject(DOCUMENT_SETTINGS) private readonly settings: DocumentSettingsPort) {}

  /** GET /settings/pdf. With no row yet, the Company's own details, not stored until a save. */
  @Get(DOCUMENT_SETTINGS_ROUTE)
  async get(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const form = await this.settings.form(companyId);
      if (!form) {
        res.status(404).json({ success: false, error: "Company not found" });
        return;
      }
      res.status(200).json({ success: true, data: { settings: publicDocumentSettings(form.settings), effective: form.effective, isPersisted: form.isPersisted } });
    } catch (error) {
      console.error("Error fetching PDF settings:", error);
      res.status(500).json({ success: false, error: "Failed to fetch PDF settings" });
    }
  }

  /** PUT /settings/pdf. */
  @Put(DOCUMENT_SETTINGS_ROUTE)
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const sent = documentFieldsSent((req.body ?? {}) as Record<string, unknown>);
      if (!sent.ok) {
        res.status(400).json({ success: false, error: sent.error });
        return;
      }

      const settings = await this.settings.save(companyId, sent.data);
      const effective = await this.settings.effective(companyId);
      res.status(200).json({ success: true, data: { settings: publicDocumentSettings(settings), effective, isPersisted: true } });
    } catch (error) {
      console.error("Error updating PDF settings:", error);
      res.status(500).json({ success: false, error: "Failed to update PDF settings" });
    }
  }

  /** GET /settings/pdf/context: only what the documents are drawn from, for the frontend's templates. A manager is not told what the documents do not print. */
  @Get([DOCUMENT_CONTEXT_ROUTE, MANAGER_DOCUMENT_CONTEXT_ROUTE])
  async context(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const effective = await this.settings.effective(companyId);
      const data = req.managerScope ? documentContextForManager(effective as PrintedContext) : effective;
      res.status(200).json({ success: true, data });
    } catch (error) {
      console.error("Error fetching PDF context:", error);
      res.status(500).json({ success: false, error: "Failed to fetch PDF context" });
    }
  }
}
