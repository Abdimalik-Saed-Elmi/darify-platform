import type { Prisma } from "@prisma/client";
import { formatMoney } from "@/utils/money";
import {
  EmailTemplateType,
  type NotificationType,
  SmsMessageSource,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { unitPlaceOf } from "@/utils/unit-place";
import { decodeStoredUrl } from "@/lib/sanitize";
import { getOrCreateCompanySettings } from "@/utils/company-settings";
import { isSmsCryptoConfigured } from "@/utils/sms-credentials-crypto";
import { sendSmsLogged } from "@/services/sms/sms-outbound.service";
import {
  isCompanyEmailConfigured,
  resolveCompanyResendConfig,
} from "@/services/integration/company-email";
import {
  getActiveEmailTemplate,
  normalizeEmailHtmlBody,
  renderEmailTemplate,
} from "@/services/integration/email-template.service";
import {
  sendEmailLogged,
  sendWhatsAppLogged,
} from "@/services/messaging/logged-send";
import { RELATED_ENTITY_INVOICE } from "@/constants/notification-entities";
import {
  parsePdfBase64,
  sanitizePdfFilename,
  type PdfAttachmentInput,
} from "@/utils/pdf-attachment";
import { resolveSmsActorUserId } from "@/services/messaging/sms-actor";
import { normalizeSmsPhone } from "@/services/sms/hormuud.client";

export type ReminderChannel = "sms" | "whatsapp" | "email";

export type ReminderTemplateVars = {
  tenantName: string;
  amount: string;
  totalAmount: string;
  paidAmount: string;
  remainingBalance: string;
  dueDate: string;
  periodLabel: string;
  property: string;
  unit: string;
  invoiceNumber: string;
  company: string;
  companyLogo: string;
  notes: string;
  year: string;
};

export type ChannelConfig = {
  sms: { configured: boolean; hasPhone: boolean };
  whatsapp: { configured: boolean; hasPhone: boolean };
  email: { configured: boolean; hasEmail: boolean };
};

export type ChannelSendResult = {
  channel: ReminderChannel;
  success: boolean;
  error?: string;
};

export type ReminderContext = {
  invoice: {
    id: string;
    invoiceNumber: string;
    balance: number;
    paidAmount: number;
    totalAmount: number;
    dueDate: string;
    periodStartDate: string;
    periodEndDate: string;
    notes: string | null;
    status: string;
  };
  tenant: {
    id: string;
    displayName: string;
    contactPhone: string | null;
    contactEmail: string | null;
  };
  property: string;
  unit: string;
  companyName: string;
  companyLogo: string;
  currency: string;
  /** Prebuilt merge vars for client-side live preview. */
  mergeVars: ReminderTemplateVars;
  channels: ChannelConfig;
  templates: {
    sms: string;
    whatsapp: string;
    emailSubject: string;
    emailBody: string;
  };
  preview: {
    sms: string;
    whatsapp: string;
    emailSubject: string;
    emailBody: string;
  };
};

/** Money in the Company's own currency ($ for USD, KSh for KES, …). */
function formatAmount(amount: number, currency: string): string {
  return formatMoney(amount, currency);
}

function formatDate(d: Date): string {
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Core fields shared with utility bill reminders; extended fields optional. */
export type ReminderTemplateVarsInput = {
  tenantName: string;
  amount: string;
  dueDate: string;
  property: string;
  unit: string;
  invoiceNumber: string;
  company: string;
  totalAmount?: string;
  paidAmount?: string;
  remainingBalance?: string;
  periodLabel?: string;
  companyLogo?: string;
  notes?: string;
  year?: string;
};

export function renderReminderTemplate(
  template: string,
  vars: ReminderTemplateVarsInput,
  options?: { escape?: boolean },
): string {
  const remaining = vars.remainingBalance ?? vars.amount;
  const periodLabel = vars.periodLabel ?? vars.dueDate;
  return renderEmailTemplate(
    template,
    {
      tenantName: vars.tenantName,
      name: vars.tenantName,
      amount: vars.amount,
      totalAmount: vars.totalAmount ?? vars.amount,
      paidAmount: vars.paidAmount ?? "",
      remainingBalance: remaining,
      balance: remaining,
      dueDate: vars.dueDate,
      date: vars.dueDate,
      periodLabel,
      period: periodLabel,
      property: vars.property,
      unit: vars.unit,
      unitLabel: vars.unit,
      invoiceNumber: vars.invoiceNumber,
      company: vars.company,
      companyName: vars.company,
      companyLogo: vars.companyLogo ?? "",
      year: vars.year || String(new Date().getFullYear()),
      notes: vars.notes ?? "",
    },
    { escape: options?.escape ?? /<[a-z][\s\S]*>/i.test(template) },
  );
}

function formatPeriodLabel(start: Date, end: Date): string {
  return `${formatDate(start)} – ${formatDate(end)}`;
}

function buildReminderVars(input: {
  tenantName: string;
  balance: number;
  paidAmount: number;
  totalAmount: number;
  dueDate: Date;
  periodStartDate: Date;
  periodEndDate: Date;
  property: string;
  unit: string;
  invoiceNumber: string;
  company: string;
  companyLogo?: string | null;
  notes?: string | null;
  currency: string;
}): ReminderTemplateVars {
  const remaining = formatAmount(input.balance, input.currency);
  return {
    tenantName: input.tenantName,
    amount: remaining,
    totalAmount: formatAmount(input.totalAmount, input.currency),
    paidAmount: formatAmount(input.paidAmount, input.currency),
    remainingBalance: remaining,
    dueDate: formatDate(input.dueDate),
    periodLabel: formatPeriodLabel(input.periodStartDate, input.periodEndDate),
    property: input.property,
    unit: input.unit,
    invoiceNumber: input.invoiceNumber,
    company: input.company,
    companyLogo: decodeStoredUrl(input.companyLogo) || "",
    notes: input.notes?.trim() || "",
    year: String(input.dueDate.getFullYear() || new Date().getFullYear()),
  };
}

function defaultTemplates(vars: ReminderTemplateVars) {
  return {
    sms: `Hi {tenantName}, payment reminder: invoice {invoiceNumber} of {amount} due {dueDate} for {unit} at {property}. - {company}`,
    whatsapp: `Hi {tenantName}! 👋\n\nThis is a friendly reminder that your payment of *{amount}* is due on *{dueDate}* for unit *{unit}* at {property}.\n\nInvoice: {invoiceNumber}\n\nYour invoice PDF is attached.\n\nThank you,\n{company}`,
    emailSubject: `Payment Reminder - {invoiceNumber}`,
    emailBody: `<div style="font-family:Inter,system-ui,sans-serif;line-height:1.6;color:#0f172a;max-width:560px">
  <p>Dear {tenantName},</p>
  <p>This is a reminder that your payment of <strong>{amount}</strong> is due on <strong>{dueDate}</strong>.</p>
  <table style="width:100%;border-collapse:collapse;margin:16px 0">
    <tr><td style="padding:8px 0;color:#64748b">Invoice</td><td style="padding:8px 0;font-weight:600">{invoiceNumber}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Property</td><td style="padding:8px 0">{property}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Unit</td><td style="padding:8px 0">{unit}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Amount due</td><td style="padding:8px 0;font-weight:600;color:#dc2626">{amount}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Due date</td><td style="padding:8px 0">{dueDate}</td></tr>
  </table>
  <p>Please find your invoice PDF attached to this email.</p>
  <p>Please arrange payment at your earliest convenience.</p>
  <p style="color:#64748b;font-size:13px">— {company}</p>
</div>`,
  };
}

export async function resolveChannelConfig(
  companyId: string,
  phone: string | null,
  email: string | null,
): Promise<ChannelConfig> {
  const [smsSettings, waSettings, companySettings] = await Promise.all([
    prisma.companySmsSettings.findUnique({ where: { companyId } }),
    prisma.companyWhatsAppSettings.findUnique({ where: { companyId } }),
    getOrCreateCompanySettings(companyId),
  ]);

  const smsConfigured = Boolean(
    isSmsCryptoConfigured() && smsSettings?.apiPasswordEncrypted,
  );
  const whatsappConfigured = Boolean(
    waSettings?.webStatus === "ready" && waSettings.enabled !== false,
  );
  const emailConfigured = isCompanyEmailConfigured(companySettings);

  return {
    sms: { configured: smsConfigured, hasPhone: Boolean(phone?.trim()) },
    whatsapp: {
      configured: whatsappConfigured,
      hasPhone: Boolean(phone?.trim()),
    },
    email: { configured: emailConfigured, hasEmail: Boolean(email?.trim()) },
  };
}

async function resolveTenantPhone(
  companyId: string,
  tenantId: string,
  contactPhone: string | null,
  userId: string | null,
): Promise<string | null> {
  const direct = contactPhone?.trim();
  if (direct) return direct;

  if (!userId) return null;

  const user = await prisma.user.findFirst({
    where: { id: userId, companyId, isDeleted: false },
    select: { phone: true },
  });
  return user?.phone?.trim() || null;
}

export async function getInvoiceReminderContext(
  companyId: string,
  invoiceId: string,
): Promise<ReminderContext | null> {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, companyId, isDeleted: false },
    include: {
      tenant: {
        select: {
          id: true,
          displayName: true,
          contactEmail: true,
          contactPhone: true,
          userId: true,
        },
      },
      unit: {
        select: {
          unitNumber: true,
          propertyId: true,
          building: { select: { name: true } },
        },
      },
      company: { select: { name: true, currency: true, logo: true } },
    },
  });

  if (!invoice) return null;

  const phone = await resolveTenantPhone(
    companyId,
    invoice.tenant.id,
    invoice.tenant.contactPhone,
    invoice.tenant.userId,
  );
  const email = invoice.tenant.contactEmail?.trim() || null;

  const vars = buildReminderVars({
    tenantName: invoice.tenant.displayName || "Tenant",
    balance: invoice.balance,
    paidAmount: invoice.paidAmount,
    totalAmount: invoice.totalAmount,
    dueDate: invoice.dueDate,
    periodStartDate: invoice.periodStartDate,
    periodEndDate: invoice.periodEndDate,
    property: await unitPlaceOf(prisma, invoice.unit),
    unit: invoice.unit.unitNumber,
    invoiceNumber: invoice.invoiceNumber,
    company: invoice.company.name,
    companyLogo: invoice.company.logo,
    notes: invoice.notes,
    currency: invoice.company.currency,
  });

  const templates = defaultTemplates(vars);
  const activeEmail = await getActiveEmailTemplate(
    companyId,
    EmailTemplateType.INVOICE,
  );
  if (activeEmail) {
    templates.emailSubject = activeEmail.subject;
    templates.emailBody = activeEmail.htmlBody;
  }
  const channels = await resolveChannelConfig(companyId, phone, email);

  return {
    invoice: {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      balance: invoice.balance,
      paidAmount: invoice.paidAmount,
      totalAmount: invoice.totalAmount,
      dueDate: invoice.dueDate.toISOString(),
      periodStartDate: invoice.periodStartDate.toISOString(),
      periodEndDate: invoice.periodEndDate.toISOString(),
      notes: invoice.notes,
      status: invoice.status,
    },
    tenant: {
      id: invoice.tenant.id,
      displayName: vars.tenantName,
      contactPhone: phone,
      contactEmail: email,
    },
    property: vars.property,
    unit: vars.unit,
    companyName: vars.company,
    companyLogo: vars.companyLogo,
    currency: invoice.company.currency,
    mergeVars: vars,
    channels,
    templates: {
      sms: templates.sms,
      whatsapp: templates.whatsapp,
      emailSubject: templates.emailSubject,
      emailBody: templates.emailBody,
    },
    preview: {
      sms: renderReminderTemplate(templates.sms, vars),
      whatsapp: renderReminderTemplate(templates.whatsapp, vars),
      emailSubject: renderReminderTemplate(templates.emailSubject, vars),
      emailBody: renderReminderTemplate(templates.emailBody, vars),
    },
  };
}

export type SendInvoiceReminderInput = {
  companyId: string;
  invoiceId: string;
  sentByUserId?: string | null;
  channels: ReminderChannel[];
  toPhone?: string;
  toEmail?: string;
  attachPdf?: boolean;
  pdf?: PdfAttachmentInput;
  messages?: {
    sms?: string;
    whatsapp?: string;
    emailSubject?: string;
    emailBody?: string;
  };
  /** SMS audit source; automated Reminders pass AUTOMATION. */
  source?: SmsMessageSource;
  /** SMS audit tag for automated Reminders (rent due / overdue). */
  notificationType?: NotificationType;
};

export async function sendInvoiceReminder(
  input: SendInvoiceReminderInput,
): Promise<{
  results: ChannelSendResult[];
  reminderId: string | null;
}> {
  const context = await getInvoiceReminderContext(
    input.companyId,
    input.invoiceId,
  );
  if (!context) {
    throw new Error("Invoice not found");
  }

  if (["PAID", "CANCELLED"].includes(context.invoice.status)) {
    throw new Error("Cannot send reminder for paid or cancelled invoices");
  }

  const vars: ReminderTemplateVars = context.mergeVars;

  const smsBody = input.messages?.sms
    ? renderReminderTemplate(input.messages.sms, vars)
    : context.preview.sms;
  const whatsappBody = input.messages?.whatsapp
    ? renderReminderTemplate(input.messages.whatsapp, vars)
    : context.preview.whatsapp;
  const emailSubject = input.messages?.emailSubject
    ? renderReminderTemplate(input.messages.emailSubject, vars)
    : context.preview.emailSubject;
  const emailBodyHtml = normalizeEmailHtmlBody(
    input.messages?.emailBody
      ? renderReminderTemplate(input.messages.emailBody, vars)
      : context.preview.emailBody,
  );

  const smsActorId = await resolveSmsActorUserId(
    input.companyId,
    input.sentByUserId,
  );

  const phoneRaw =
    input.toPhone?.trim() || context.tenant.contactPhone?.trim() || null;
  const normalizedPhone = phoneRaw ? normalizeSmsPhone(phoneRaw) : null;
  const emailRaw =
    input.toEmail?.trim() || context.tenant.contactEmail?.trim() || null;

  const results: ChannelSendResult[] = [];
  const attachPdf = input.attachPdf !== false;
  const pdfFilename = input.pdf
    ? sanitizePdfFilename(
        input.pdf.filename,
        `Invoice-${context.invoice.invoiceNumber}.pdf`,
      )
    : `Invoice-${context.invoice.invoiceNumber}.pdf`;
  let pdfBuffer: Buffer | null = null;
  if (attachPdf && input.pdf?.base64) {
    try {
      pdfBuffer = parsePdfBase64(input.pdf.base64);
    } catch (err) {
      throw new Error(
        err instanceof Error ? err.message : "Invalid PDF attachment",
      );
    }
  }

  for (const channel of input.channels) {
    if (channel === "sms") {
      if (!context.channels.sms.configured) {
        results.push({
          channel,
          success: false,
          error: "SMS is not configured for this company",
        });
        continue;
      }
      if (!normalizedPhone) {
        results.push({
          channel,
          success: false,
          error: phoneRaw
            ? "Invalid phone number format"
            : "No phone number provided",
        });
        continue;
      }
      if (!smsActorId) {
        results.push({
          channel,
          success: false,
          error: "No admin user available to send SMS",
        });
        continue;
      }
      try {
        const smsResult = await sendSmsLogged({
          companyId: input.companyId,
          createdById: smsActorId,
          toPhoneRaw: phoneRaw!,
          body: smsBody,
          buildingId: undefined,
          source: input.source ?? SmsMessageSource.MANUAL_NOTIFICATION,
          notificationType: input.notificationType,
          relatedEntityType: RELATED_ENTITY_INVOICE,
          relatedEntityId: input.invoiceId,
        });
        results.push({
          channel,
          success: smsResult.status === "SENT",
          error: smsResult.failureReason ?? undefined,
        });
      } catch (err) {
        results.push({
          channel,
          success: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      continue;
    }

    if (channel === "whatsapp") {
      if (!context.channels.whatsapp.configured) {
        results.push({
          channel,
          success: false,
          error: "WhatsApp is not connected for this company",
        });
        continue;
      }
      if (!normalizedPhone) {
        results.push({
          channel,
          success: false,
          error: phoneRaw
            ? "Invalid phone number format"
            : "No phone number provided",
        });
        continue;
      }
      const waResult = await sendWhatsAppLogged({
        companyId: input.companyId,
        sentById: input.sentByUserId,
        scope: { type: "company", companyId: input.companyId },
        to: phoneRaw!,
        body: whatsappBody,
        document:
          attachPdf && pdfBuffer && input.pdf?.base64
            ? { base64: input.pdf.base64, filename: pdfFilename }
            : undefined,
        relatedType: RELATED_ENTITY_INVOICE,
        relatedId: input.invoiceId,
      });
      results.push(
        waResult.success
          ? { channel, success: true }
          : { channel, success: false, error: waResult.error },
      );
      continue;
    }

    if (channel === "email") {
      if (!context.channels.email.configured) {
        results.push({
          channel,
          success: false,
          error: "Resend email is not configured for this company",
        });
        continue;
      }
      if (!emailRaw) {
        results.push({
          channel,
          success: false,
          error: "No email address provided",
        });
        continue;
      }
      const emailResult = await sendEmailLogged({
        companyId: input.companyId,
        sentById: input.sentByUserId,
        config: await resolveCompanyResendConfig(input.companyId),
        to: emailRaw,
        subject: emailSubject,
        html: emailBodyHtml,
        attachments:
          attachPdf && pdfBuffer
            ? [
                {
                  filename: pdfFilename,
                  content: pdfBuffer,
                  contentType: "application/pdf",
                },
              ]
            : undefined,
        relatedType: RELATED_ENTITY_INVOICE,
        relatedId: input.invoiceId,
      });
      results.push(
        emailResult.success
          ? { channel, success: true }
          : { channel, success: false, error: emailResult.error },
      );
    }
  }

  let reminderId: string | null = null;
  if (smsActorId || input.sentByUserId) {
    const actorId =
      input.sentByUserId || smsActorId || (await resolveSmsActorUserId(input.companyId));
    if (actorId) {
      const row = await prisma.invoiceReminder.create({
        data: {
          companyId: input.companyId,
          invoiceId: input.invoiceId,
          tenantId: context.tenant.id,
          sentById: actorId,
          channels: input.channels,
          channelResults: results as unknown as Prisma.InputJsonValue,
          messages: {
            sms: smsBody,
            whatsapp: whatsappBody,
            emailSubject,
            emailBody: emailBodyHtml,
          } as Prisma.InputJsonValue,
        },
      });
      reminderId = row.id;
    }
  }

  return { results, reminderId };
}
