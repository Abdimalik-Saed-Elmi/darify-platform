import { Injectable } from "@nestjs/common";
import { OutboundMessageChannel, OutboundMessageStatus, type EmailTemplateType } from "@prisma/client";
import prisma from "@/lib/prisma";
import { getOrCreateCompanySettings } from "@/utils/company-settings";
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
import {
  beginWhatsAppWebConnection,
  buildWhatsAppHooks,
  companyRowToPayload,
  disconnectWhatsAppScope,
  mergeWhatsAppWebState,
  resolveWhatsAppConnectAfterError,
} from "@/services/integration/whatsapp-settings.helper";
import { sendWhatsAppWebMessage, sessionKeyFromScope } from "@/services/integration/whatsapp-web.service";
import { recordOutboundMessage } from "@/services/messaging/outbound-message-record";
import type { EmailSettingsRow, EmailSettingsUpdate, SmsSettingsRow } from "../domain/company-settings";
import type {
  EmailSettingsPort,
  EmailTemplatePreview,
  EmailTemplatesPort,
  EmailTemplateView,
  SmsSettingsPort,
  WhatsAppLink,
  WhatsAppSettingsPort,
  WhatsAppSettingsView,
} from "../application/company-settings";

/*
 * COMPANY SETTINGS A'S DATABASE (issue #221): the Prisma calls of the four Express controllers, unchanged. The template
 * and WhatsApp services stay where they are - the global mount, the utility companies and the senders use them too.
 */

@Injectable()
export class PrismaEmailSettings implements EmailSettingsPort {
  async getOrCreate(companyId: string): Promise<EmailSettingsRow> {
    return getOrCreateCompanySettings(companyId);
  }
  async update(companyId: string, data: EmailSettingsUpdate): Promise<EmailSettingsRow> {
    return prisma.companySettings.update({ where: { companyId }, data });
  }
}

@Injectable()
export class PrismaEmailTemplates implements EmailTemplatesPort {
  readonly placeholders = EMAIL_TEMPLATE_PLACEHOLDERS;

  async list(companyId: string, type?: string): Promise<EmailTemplateView[]> {
    return (await listEmailTemplates(companyId, type as EmailTemplateType | undefined)).map(toPublicEmailTemplate);
  }
  async find(companyId: string, id: string): Promise<EmailTemplateView | null> {
    const row = await getEmailTemplateById(companyId, id);
    return row && toPublicEmailTemplate(row);
  }
  async create(input: { companyId: string; name: string; type: string; subject: string; htmlBody: string; activate?: boolean }): Promise<EmailTemplateView> {
    return toPublicEmailTemplate(await createEmailTemplate({ ...input, type: input.type as EmailTemplateType }));
  }
  async update(input: { companyId: string; id: string; name?: string; subject?: string; htmlBody?: string }): Promise<EmailTemplateView | null> {
    const row = await updateEmailTemplate(input);
    return row && toPublicEmailTemplate(row);
  }
  async activate(companyId: string, id: string): Promise<EmailTemplateView | null> {
    const row = await activateEmailTemplate(companyId, id);
    return row && toPublicEmailTemplate(row);
  }
  async restoreDefault(companyId: string, id: string): Promise<EmailTemplateView | null> {
    const row = await restoreDefaultEmailTemplate(companyId, id);
    return row && toPublicEmailTemplate(row);
  }
  async remove(companyId: string, id: string): Promise<{ ok: true } | { ok: false; error: string }> {
    return deleteEmailTemplate(companyId, id);
  }
  async preview(companyId: string, input: { type: string; subject: string; htmlBody: string; vars?: Record<string, string | number | null> }): Promise<EmailTemplatePreview> {
    const company = await prisma.company.findFirst({
      where: { id: companyId, isDeleted: false },
      select: { name: true, email: true, phone: true, address: true, city: true, country: true, logo: true },
    });
    const vars = { ...sampleEmailTemplateVars(input.type as EmailTemplateType, company), ...(input.vars || {}) };
    return {
      subject: renderEmailTemplate(input.subject, vars),
      htmlBody: renderEmailTemplate(normalizeEmailHtmlBody(input.htmlBody), vars),
      vars,
      placeholders: EMAIL_TEMPLATE_PLACEHOLDERS,
    };
  }
}

@Injectable()
export class PrismaSmsSettings implements SmsSettingsPort {
  async find(companyId: string): Promise<SmsSettingsRow | null> {
    return prisma.companySmsSettings.findUnique({ where: { companyId } });
  }
  async create(companyId: string, data: SmsSettingsRow): Promise<SmsSettingsRow> {
    return prisma.companySmsSettings.create({ data: { companyId, ...data } });
  }
  async update(companyId: string, data: SmsSettingsRow): Promise<SmsSettingsRow> {
    return prisma.companySmsSettings.update({ where: { companyId }, data });
  }
}

const companyScope = (companyId: string) => ({ type: "company" as const, companyId });

@Injectable()
export class PrismaWhatsAppSettings implements WhatsAppSettingsPort {
  async current(companyId: string): Promise<WhatsAppSettingsView> {
    const row = await prisma.companyWhatsAppSettings.findUnique({ where: { companyId } });
    return mergeWhatsAppWebState(companyScope(companyId), companyRowToPayload(row));
  }
  async isLinked(companyId: string): Promise<boolean> {
    const row = await prisma.companyWhatsAppSettings.findUnique({ where: { companyId } });
    return row?.webStatus === "ready";
  }
  async setEnabled(companyId: string, enabled: boolean): Promise<WhatsAppSettingsView> {
    const saved = await prisma.companyWhatsAppSettings.update({ where: { companyId }, data: { enabled } });
    return mergeWhatsAppWebState(companyScope(companyId), companyRowToPayload(saved));
  }
  async connect(companyId: string): Promise<WhatsAppLink> {
    return beginWhatsAppWebConnection(companyScope(companyId));
  }
  async connectAfterError(companyId: string): Promise<WhatsAppLink | null> {
    return resolveWhatsAppConnectAfterError(companyScope(companyId));
  }
  async disconnect(companyId: string): Promise<WhatsAppSettingsView> {
    await disconnectWhatsAppScope(companyScope(companyId));
    return companyRowToPayload(null);
  }
  async sendText(companyId: string, toPhone: string, message: string): Promise<void> {
    const scope = companyScope(companyId);
    await sendWhatsAppWebMessage(sessionKeyFromScope(scope), toPhone, message, buildWhatsAppHooks(scope));
  }
  async logMessage(entry: { companyId: string; sentById?: string; to: string; body: string; status: "SENT" | "FAILED"; error?: string }): Promise<void> {
    await recordOutboundMessage({ ...entry, channel: OutboundMessageChannel.WHATSAPP, status: OutboundMessageStatus[entry.status] });
  }
}
