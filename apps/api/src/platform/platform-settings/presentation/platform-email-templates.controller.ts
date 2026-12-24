import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { PLATFORM_EMAIL_TEMPLATES_HANDLERS, type PlatformEmailTemplatesHandlers } from "../application/platform-email-templates";
import { EMAIL_TEMPLATES_ROUTE, EMAIL_TEMPLATE_ACTIVATE_ROUTE, EMAIL_TEMPLATE_PREVIEW_ROUTE, EMAIL_TEMPLATE_RESTORE_ROUTE, EMAIL_TEMPLATE_ROUTE, EMAIL_TEMPLATE_TEST_ROUTE } from "./platform-email-templates.routes";

/** THE PLATFORM'S E-MAIL TEMPLATES ON NESTJS (ADR-060): every route of email-templates.Routes.ts, which is deleted. /preview and /test are registered before /:id, as they were. */
@Controller()
export class PlatformEmailTemplatesController {
  constructor(@Inject(PLATFORM_EMAIL_TEMPLATES_HANDLERS) private readonly handlers: PlatformEmailTemplatesHandlers) {}

  /** GET /global/settings/email-templates (listTemplates). */
  @Get(EMAIL_TEMPLATES_ROUTE)
  list(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.listTemplates(req as never, res as never);
  }

  /** POST /global/settings/email-templates/preview (previewTemplate). */
  @Post(EMAIL_TEMPLATE_PREVIEW_ROUTE)
  preview(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.previewTemplate(req as never, res as never);
  }

  /** POST /global/settings/email-templates/test (testTemplate). */
  @Post(EMAIL_TEMPLATE_TEST_ROUTE)
  test(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.testTemplate(req as never, res as never);
  }

  /** POST /global/settings/email-templates (createTemplate). */
  @Post(EMAIL_TEMPLATES_ROUTE)
  create(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.createTemplate(req as never, res as never);
  }

  /** GET /global/settings/email-templates/:id (getTemplate). */
  @Get(EMAIL_TEMPLATE_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.getTemplate(req as never, res as never);
  }

  /** PUT /global/settings/email-templates/:id (updateTemplate). */
  @Put(EMAIL_TEMPLATE_ROUTE)
  update(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.updateTemplate(req as never, res as never);
  }

  /** POST /global/settings/email-templates/:id/activate (activateTemplate). */
  @Post(EMAIL_TEMPLATE_ACTIVATE_ROUTE)
  activate(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.activateTemplate(req as never, res as never);
  }

  /** POST /global/settings/email-templates/:id/restore-default (restoreTemplate). */
  @Post(EMAIL_TEMPLATE_RESTORE_ROUTE)
  restore(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.restoreTemplate(req as never, res as never);
  }

  /** DELETE /global/settings/email-templates/:id (removeTemplate). */
  @Delete(EMAIL_TEMPLATE_ROUTE)
  remove(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.removeTemplate(req as never, res as never);
  }
}
