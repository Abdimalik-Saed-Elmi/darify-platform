import { Request, Response } from "express";
import { PlatformEmailTemplateType } from "@prisma/client";
import logger from "@/utils/logger";
import {
  createPlatformEmailTemplateSchema,
  listPlatformEmailTemplatesQuerySchema,
  previewPlatformEmailTemplateSchema,
  testPlatformEmailTemplateSchema,
  updatePlatformEmailTemplateSchema,
} from "@/validation/global/PlatformEmailTemplateValidation";
import {
  normalizeEmailHtmlBody,
  renderEmailTemplate,
} from "@/services/integration/email-template.service";
import { createAuditLog } from "@/lib/audit-log-writer";
import {
  AnotherTemplateActivated,
  PLATFORM_EMAIL_TEMPLATE_PLACEHOLDERS,
  activatePlatformEmailTemplate,
  createPlatformEmailTemplate,
  deletePlatformEmailTemplate,
  getPlatformEmailTemplateById,
  listPlatformEmailTemplates,
  restoreDefaultPlatformEmailTemplate,
  samplePlatformEmailTemplateVars,
  sendPlatformEmailTemplateTest,
  toPublicPlatformEmailTemplate,
  updatePlatformEmailTemplate,
} from "@/services/integration/platform-email-template.service";

type Actor = { id?: string; name?: string; email?: string; role?: string; companyId?: string };
type TemplateFacts = { id: string; name: string; type: string; subject: string; isDefault: boolean; isActive: boolean };

/** What an audit row keeps of a template: the body is left out, it is the template's own text. */
const facts = (t: TemplateFacts) => ({ id: t.id, name: t.name, type: t.type, subject: t.subject, isDefault: t.isDefault, isActive: t.isActive });

/** Every write to a platform e-mail template is recorded: who, which template, and what it was and became. */
function auditTemplate(req: Request, action: "CREATE" | "UPDATE" | "DELETE", description: string, row: TemplateFacts, before?: TemplateFacts) {
  const user = (req as Request & { user?: Actor }).user;
  return createAuditLog({
    action,
    entityType: "PLATFORM_EMAIL_TEMPLATE",
    entityId: row.id,
    oldData: before ? facts(before) : undefined,
    newData: action === "DELETE" ? undefined : facts(row),
    description: `${description}: ${row.name}`,
    ipAddress: req.ip,
    userAgent: req.get("User-Agent"),
    userId: user?.id,
    userName: user?.name,
    userEmail: user?.email,
    userRole: user?.role,
    companyId: user?.companyId,
  });
}

/** Another template of the type was switched on at the same moment: a refusal, not a fault. */
const refusedAsAnotherActive = (res: Response, error: unknown) =>
  error instanceof AnotherTemplateActivated ? res.status(409).json({ success: false, error: error.message, code: "ANOTHER_TEMPLATE_ACTIVATED" }) : null;

/** GET /api/v1/global/settings/email-templates */
export const listTemplates = async (req: Request, res: Response) => {
  try {
    const parsed = listPlatformEmailTemplatesQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const rows = await listPlatformEmailTemplates(
      parsed.data.type as PlatformEmailTemplateType | undefined,
    );

    return res.status(200).json({
      success: true,
      data: {
        templates: rows.map(toPublicPlatformEmailTemplate),
        placeholders: PLATFORM_EMAIL_TEMPLATE_PLACEHOLDERS,
      },
    });
  } catch (error) {
    logger.error("listPlatformEmailTemplates failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** GET /api/v1/global/settings/email-templates/:id */
export const getTemplate = async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || "");
    const row = await getPlatformEmailTemplateById(id);
    if (!row) {
      return res.status(404).json({ success: false, error: "Template not found" });
    }

    return res.status(200).json({
      success: true,
      data: toPublicPlatformEmailTemplate(row),
    });
  } catch (error) {
    logger.error("getPlatformEmailTemplate failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** POST /api/v1/global/settings/email-templates */
export const createTemplate = async (req: Request, res: Response) => {
  try {
    const parsed = createPlatformEmailTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const row = await createPlatformEmailTemplate({
      name: parsed.data.name,
      type: parsed.data.type as PlatformEmailTemplateType,
      subject: parsed.data.subject,
      htmlBody: parsed.data.htmlBody,
      activate: parsed.data.activate,
    });
    await auditTemplate(req, "CREATE", row.isActive ? "Created and switched on the platform e-mail template" : "Created the platform e-mail template", row);

    return res.status(201).json({
      success: true,
      data: toPublicPlatformEmailTemplate(row),
      message: "Email template created",
    });
  } catch (error) {
    if (refusedAsAnotherActive(res, error)) return;
    logger.error("createPlatformEmailTemplate failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** PUT /api/v1/global/settings/email-templates/:id */
export const updateTemplate = async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || "");
    const parsed = updatePlatformEmailTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const before = await getPlatformEmailTemplateById(id);
    const row = await updatePlatformEmailTemplate({
      id,
      name: parsed.data.name,
      subject: parsed.data.subject,
      htmlBody: parsed.data.htmlBody,
    });
    if (!row) {
      return res.status(404).json({ success: false, error: "Template not found" });
    }
    await auditTemplate(req, "UPDATE", "Changed the platform e-mail template", row, before ?? undefined);

    return res.status(200).json({
      success: true,
      data: toPublicPlatformEmailTemplate(row),
      message: "Email template updated",
    });
  } catch (error) {
    logger.error("updatePlatformEmailTemplate failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** POST /api/v1/global/settings/email-templates/:id/activate */
export const activateTemplate = async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || "");
    const before = await getPlatformEmailTemplateById(id);
    const row = await activatePlatformEmailTemplate(id);
    if (!row) {
      return res.status(404).json({ success: false, error: "Template not found" });
    }
    await auditTemplate(req, "UPDATE", "Switched on the platform e-mail template", row, before ?? undefined);

    return res.status(200).json({
      success: true,
      data: toPublicPlatformEmailTemplate(row),
      message: "Template activated",
    });
  } catch (error) {
    if (refusedAsAnotherActive(res, error)) return;
    logger.error("activatePlatformEmailTemplate failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** POST /api/v1/global/settings/email-templates/:id/restore-default */
export const restoreTemplate = async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || "");
    const existing = await getPlatformEmailTemplateById(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: "Template not found" });
    }
    if (!existing.isDefault) {
      return res.status(400).json({
        success: false,
        error: "Only default templates can be restored",
      });
    }

    const row = await restoreDefaultPlatformEmailTemplate(id);
    if (!row) {
      return res.status(400).json({ success: false, error: "Unable to restore template" });
    }
    await auditTemplate(req, "UPDATE", "Restored the default platform e-mail template", row, existing);

    return res.status(200).json({
      success: true,
      data: toPublicPlatformEmailTemplate(row),
      message: "Default template restored",
    });
  } catch (error) {
    logger.error("restoreDefaultPlatformEmailTemplate failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** DELETE /api/v1/global/settings/email-templates/:id */
export const removeTemplate = async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || "");
    const before = await getPlatformEmailTemplateById(id);
    const result = await deletePlatformEmailTemplate(id);
    if (!result.ok) {
      const status = result.error === "Template not found" ? 404 : 400;
      return res.status(status).json({ success: false, error: result.error });
    }
    if (before) await auditTemplate(req, "DELETE", "Deleted the platform e-mail template", before, before);

    return res.status(200).json({
      success: true,
      message: "Email template deleted",
    });
  } catch (error) {
    logger.error("deletePlatformEmailTemplate failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** POST /api/v1/global/settings/email-templates/preview */
export const previewTemplate = async (req: Request, res: Response) => {
  try {
    const parsed = previewPlatformEmailTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const type = (parsed.data.type || "WELCOME") as PlatformEmailTemplateType;
    const sample = samplePlatformEmailTemplateVars(type);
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
        placeholders: PLATFORM_EMAIL_TEMPLATE_PLACEHOLDERS,
      },
    });
  } catch (error) {
    logger.error("previewPlatformEmailTemplate failed", error);
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};

/** POST /api/v1/global/settings/email-templates/test */
export const testTemplate = async (req: Request, res: Response) => {
  try {
    const parsed = testPlatformEmailTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    let type = (parsed.data.type || "WELCOME") as PlatformEmailTemplateType;
    let subject = parsed.data.subject;
    let htmlBody = parsed.data.htmlBody;

    if (parsed.data.id) {
      const row = await getPlatformEmailTemplateById(parsed.data.id);
      if (!row) {
        return res.status(404).json({ success: false, error: "Template not found" });
      }
      type = row.type;
      subject = subject || row.subject;
      htmlBody = htmlBody || row.htmlBody;
    }

    if (!subject?.trim() || !htmlBody?.trim()) {
      return res.status(400).json({
        success: false,
        error: "Subject and HTML body are required",
      });
    }

    const result = await sendPlatformEmailTemplateTest({
      to: parsed.data.to,
      type,
      subject,
      htmlBody,
    });

    return res.status(200).json({
      success: true,
      data: result,
      message: `Test email sent to ${parsed.data.to}`,
    });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Failed to send test email";
    logger.error("testPlatformEmailTemplate failed", error);
    return res.status(400).json({ success: false, error: msg });
  }
};
