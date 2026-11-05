import { Request, Response } from "express";
import { EmailTemplateType } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  createEmailTemplateSchema,
  listEmailTemplatesQuerySchema,
  previewEmailTemplateSchema,
  updateEmailTemplateSchema,
} from "@/validation/admin/setting/EmailTemplateValidation";
import {
  EMAIL_TEMPLATE_PLACEHOLDERS,
  activateEmailTemplate,
  createEmailTemplate,
  deleteEmailTemplate,
  getEmailTemplateById,
  listEmailTemplates,
  normalizeEmailHtmlBody,
  renderEmailTemplate,
  restoreDefaultEmailTemplate,
  sampleEmailTemplateVars,
  toPublicEmailTemplate,
  updateEmailTemplate,
} from "@/services/integration/email-template.service";

/** GET /api/v1/admin/settings/email-templates */
export const listTemplates = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = listEmailTemplatesQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const rows = await listEmailTemplates(
      companyId,
      parsed.data.type as EmailTemplateType | undefined,
    );

    return res.status(200).json({
      success: true,
      data: {
        templates: rows.map(toPublicEmailTemplate),
        placeholders: EMAIL_TEMPLATE_PLACEHOLDERS,
      },
    });
  } catch (error) {
    logger.error("listEmailTemplates failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** GET /api/v1/admin/settings/email-templates/:id */
export const getTemplate = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const id = String(req.params.id || "");
    const row = await getEmailTemplateById(companyId, id);
    if (!row) {
      return res.status(404).json({ success: false, error: "Template not found" });
    }

    return res.status(200).json({
      success: true,
      data: toPublicEmailTemplate(row),
    });
  } catch (error) {
    logger.error("getEmailTemplate failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** POST /api/v1/admin/settings/email-templates */
export const createTemplate = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = createEmailTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const row = await createEmailTemplate({
      companyId,
      name: parsed.data.name,
      type: parsed.data.type as EmailTemplateType,
      subject: parsed.data.subject,
      htmlBody: parsed.data.htmlBody,
      activate: parsed.data.activate,
    });

    return res.status(201).json({
      success: true,
      data: toPublicEmailTemplate(row),
      message: "Email template created",
    });
  } catch (error) {
    logger.error("createEmailTemplate failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** PUT /api/v1/admin/settings/email-templates/:id */
export const updateTemplate = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const id = String(req.params.id || "");
    const parsed = updateEmailTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const row = await updateEmailTemplate({
      companyId,
      id,
      name: parsed.data.name,
      subject: parsed.data.subject,
      htmlBody: parsed.data.htmlBody,
    });
    if (!row) {
      return res.status(404).json({ success: false, error: "Template not found" });
    }

    return res.status(200).json({
      success: true,
      data: toPublicEmailTemplate(row),
      message: "Email template updated",
    });
  } catch (error) {
    logger.error("updateEmailTemplate failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** POST /api/v1/admin/settings/email-templates/:id/activate */
export const activateTemplate = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const id = String(req.params.id || "");
    const row = await activateEmailTemplate(companyId, id);
    if (!row) {
      return res.status(404).json({ success: false, error: "Template not found" });
    }

    return res.status(200).json({
      success: true,
      data: toPublicEmailTemplate(row),
      message: "Template activated",
    });
  } catch (error) {
    logger.error("activateEmailTemplate failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** POST /api/v1/admin/settings/email-templates/:id/restore-default */
export const restoreTemplate = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const id = String(req.params.id || "");
    const existing = await getEmailTemplateById(companyId, id);
    if (!existing) {
      return res.status(404).json({ success: false, error: "Template not found" });
    }
    if (!existing.isDefault) {
      return res.status(400).json({
        success: false,
        error: "Only default templates can be restored",
      });
    }

    const row = await restoreDefaultEmailTemplate(companyId, id);
    if (!row) {
      return res.status(400).json({ success: false, error: "Unable to restore template" });
    }

    return res.status(200).json({
      success: true,
      data: toPublicEmailTemplate(row),
      message: "Default template restored",
    });
  } catch (error) {
    logger.error("restoreDefaultEmailTemplate failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** DELETE /api/v1/admin/settings/email-templates/:id */
export const removeTemplate = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const id = String(req.params.id || "");
    const result = await deleteEmailTemplate(companyId, id);
    if (!result.ok) {
      const status = result.error === "Template not found" ? 404 : 400;
      return res.status(status).json({ success: false, error: result.error });
    }

    return res.status(200).json({
      success: true,
      message: "Email template deleted",
    });
  } catch (error) {
    logger.error("deleteEmailTemplate failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** POST /api/v1/admin/settings/email-templates/preview */
export const previewTemplate = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = previewEmailTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const type = (parsed.data.type || "OTHER") as EmailTemplateType;
    const company = await prisma.company.findFirst({
      where: { id: companyId, isDeleted: false },
      select: {
        name: true,
        email: true,
        phone: true,
        address: true,
        city: true,
        country: true,
        logo: true,
      },
    });
    const sample = sampleEmailTemplateVars(type, company);
    const vars = { ...sample, ...(parsed.data.vars || {}) };

    return res.status(200).json({
      success: true,
      data: {
        subject: renderEmailTemplate(parsed.data.subject, vars),
        htmlBody: renderEmailTemplate(
          normalizeEmailHtmlBody(parsed.data.htmlBody),
          vars,
        ),
        vars,
        placeholders: EMAIL_TEMPLATE_PLACEHOLDERS,
      },
    });
  } catch (error) {
    logger.error("previewEmailTemplate failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};
