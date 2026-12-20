import { Controller, Get, Inject, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { documentFieldsSent, publicDocumentSettings } from "@/areas/platform/document-look";
import { PORTAL_DOCUMENTS, PORTAL_PROVIDERS, type PortalDocumentsPort, type PortalProvidersPort } from "../application/portal-settings";
import { portalContextOrRespond } from "./portal-request";
import { PORTAL_DOCUMENTS_ROUTE, PORTAL_DOCUMENT_CONTEXT_ROUTE } from "./portal-settings.routes";

/**
 * THE LOOK OF A UTILITY PROVIDER'S DOCUMENTS ON NESTJS (issue #233, P2-19), which UtilityPdfSettingsController.ts served on
 * Express: each handler transcribed (Phase 2 preserves Express behaviour). The fields and their refusals are the Company
 * form's own (src/areas/platform/document-look.ts).
 */
@Controller()
export class PortalDocumentsController {
  constructor(
    @Inject(PORTAL_PROVIDERS) private readonly providers: PortalProvidersPort,
    @Inject(PORTAL_DOCUMENTS) private readonly settings: PortalDocumentsPort,
  ) {}

  /** GET /settings/pdf. */
  @Get(PORTAL_DOCUMENTS_ROUTE)
  async get(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const ctx = await portalContextOrRespond(this.providers, req, res);
      if (!ctx) return;

      const { settings, effective, isPersisted, isOwnCompanyUtility, usesParentDefaults } = await this.settings.form(ctx.utilityCompanyId);
      res.status(200).json({ success: true, data: { settings: publicDocumentSettings(settings), effective, isPersisted, isOwnCompanyUtility, usesParentDefaults } });
    } catch (error) {
      console.error("getUtilityPdfSettings", error);
      res.status(500).json({ success: false, error: "Failed to fetch PDF settings" });
    }
  }

  /** PUT /settings/pdf. Refused to an "own service": its documents look like the property company's. */
  @Put(PORTAL_DOCUMENTS_ROUTE)
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const ctx = await portalContextOrRespond(this.providers, req, res);
      if (!ctx) return;

      const isOwnService = await this.settings.isOwnService(ctx.utilityCompanyId);
      if (isOwnService === null) {
        res.status(404).json({ success: false, error: "Service provider not found" });
        return;
      }
      if (isOwnService) {
        res.status(400).json({
          success: false,
          error: 'PDF branding inherits from your property company. Uncheck "Own service (our company)" in admin settings to customize PDF branding here.',
        });
        return;
      }

      const sent = documentFieldsSent((req.body ?? {}) as Record<string, unknown>);
      if (!sent.ok) {
        res.status(400).json({ success: false, error: sent.error });
        return;
      }

      const settings = await this.settings.save(ctx.utilityCompanyId, sent.data);
      const effective = await this.settings.effective(ctx.utilityCompanyId);
      res.status(200).json({
        success: true,
        data: { settings: publicDocumentSettings(settings), effective, isPersisted: true, isOwnCompanyUtility: false, usesParentDefaults: false },
      });
    } catch (error) {
      console.error("putUtilityPdfSettings", error);
      res.status(500).json({ success: false, error: "Failed to update PDF settings" });
    }
  }

  /** GET /settings/pdf/context: only what the documents are drawn from. */
  @Get(PORTAL_DOCUMENT_CONTEXT_ROUTE)
  async context(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const ctx = await portalContextOrRespond(this.providers, req, res);
      if (!ctx) return;

      const data = await this.settings.effective(ctx.utilityCompanyId);
      res.status(200).json({ success: true, data });
    } catch (error) {
      console.error("getUtilityPdfContext", error);
      res.status(500).json({ success: false, error: "Failed to fetch PDF context" });
    }
  }
}
