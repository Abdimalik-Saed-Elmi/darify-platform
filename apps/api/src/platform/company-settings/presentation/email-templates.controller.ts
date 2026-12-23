import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { createEmailTemplateSchema, listEmailTemplatesQuerySchema, previewEmailTemplateSchema, updateEmailTemplateSchema } from "@/validation/admin/setting/EmailTemplateValidation";
import { EMAIL_TEMPLATES, type EmailTemplatesPort } from "../application/company-settings";
import {
  EMAIL_TEMPLATE_ACTIVATE_ROUTE,
  EMAIL_TEMPLATE_BY_ID_ROUTE,
  EMAIL_TEMPLATE_PREVIEW_ROUTE,
  EMAIL_TEMPLATE_RESTORE_ROUTE,
  EMAIL_TEMPLATES_ROUTE,
} from "./company-settings.routes";

/**
 * A COMPANY'S E-MAIL TEMPLATES ON NESTJS (issue #221, P2-18), which EmailTemplateController.ts served on Express: each
 * handler transcribed, the same checks in the same order (Phase 2 preserves Express behaviour).
 */
@Controller()
export class EmailTemplatesController {
  constructor(@Inject(EMAIL_TEMPLATES) private readonly templates: EmailTemplatesPort) {}

  private failed(res: Response, what: string, error: unknown): void {
    logger.error(`${what} failed`, error);
    res.status(500).json({ success: false, error: "Internal server error" });
  }
  private notFound(res: Response): void {
    res.status(404).json({ success: false, error: "Template not found" });
  }

  /** GET /settings/email-templates?type=. Makes the three default templates when the Company has none. */
  @Get(EMAIL_TEMPLATES_ROUTE)
  async list(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = listEmailTemplatesQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      const templates = await this.templates.list(companyId, parsed.data.type);
      res.status(200).json({ success: true, data: { templates, placeholders: this.templates.placeholders } });
    } catch (error) {
      this.failed(res, "listEmailTemplates", error);
    }
  }

  /** POST /settings/email-templates/preview. Writes nothing. */
  @Post(EMAIL_TEMPLATE_PREVIEW_ROUTE)
  async preview(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = previewEmailTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      const data = await this.templates.preview(companyId, { ...parsed.data, type: parsed.data.type || "OTHER" });
      res.status(200).json({ success: true, data });
    } catch (error) {
      this.failed(res, "previewEmailTemplate", error);
    }
  }

  /** POST /settings/email-templates. */
  @Post(EMAIL_TEMPLATES_ROUTE)
  async create(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = createEmailTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      const data = await this.templates.create({ ...parsed.data, companyId });
      res.status(201).json({ success: true, data, message: "Email template created" });
    } catch (error) {
      this.failed(res, "createEmailTemplate", error);
    }
  }

  /** GET /settings/email-templates/:id. */
  @Get(EMAIL_TEMPLATE_BY_ID_ROUTE)
  async get(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const data = await this.templates.find(companyId, String(req.params.id || ""));
      if (!data) {
        this.notFound(res);
        return;
      }
      res.status(200).json({ success: true, data });
    } catch (error) {
      this.failed(res, "getEmailTemplate", error);
    }
  }

  /** PUT /settings/email-templates/:id. */
  @Put(EMAIL_TEMPLATE_BY_ID_ROUTE)
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = updateEmailTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
        return;
      }

      const data = await this.templates.update({ ...parsed.data, companyId, id: String(req.params.id || "") });
      if (!data) {
        this.notFound(res);
        return;
      }
      res.status(200).json({ success: true, data, message: "Email template updated" });
    } catch (error) {
      this.failed(res, "updateEmailTemplate", error);
    }
  }

  /** POST /settings/email-templates/:id/activate. */
  @Post(EMAIL_TEMPLATE_ACTIVATE_ROUTE)
  async activate(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const data = await this.templates.activate(companyId, String(req.params.id || ""));
      if (!data) {
        this.notFound(res);
        return;
      }
      res.status(200).json({ success: true, data, message: "Template activated" });
    } catch (error) {
      this.failed(res, "activateEmailTemplate", error);
    }
  }

  /** POST /settings/email-templates/:id/restore-default. */
  @Post(EMAIL_TEMPLATE_RESTORE_ROUTE)
  async restoreDefault(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const id = String(req.params.id || "");
      const existing = await this.templates.find(companyId, id);
      if (!existing) {
        this.notFound(res);
        return;
      }
      if (!existing.isDefault) {
        res.status(400).json({ success: false, error: "Only default templates can be restored" });
        return;
      }

      const data = await this.templates.restoreDefault(companyId, id);
      if (!data) {
        res.status(400).json({ success: false, error: "Unable to restore template" });
        return;
      }
      res.status(200).json({ success: true, data, message: "Default template restored" });
    } catch (error) {
      this.failed(res, "restoreDefaultEmailTemplate", error);
    }
  }

  /** DELETE /settings/email-templates/:id. REMOVES the row, as Express did; a default or the active one is a 400. */
  @Delete(EMAIL_TEMPLATE_BY_ID_ROUTE)
  async remove(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const result = await this.templates.remove(companyId, String(req.params.id || ""));
      if (!result.ok) {
        res.status(result.error === "Template not found" ? 404 : 400).json({ success: false, error: result.error });
        return;
      }
      res.status(200).json({ success: true, message: "Email template deleted" });
    } catch (error) {
      this.failed(res, "deleteEmailTemplate", error);
    }
  }
}
