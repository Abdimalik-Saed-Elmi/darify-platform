import prisma from "@/lib/prisma";
import { unitPlaceOf } from "@/utils/unit-place";
import { formatMoney } from "@/utils/money";
import logger from "@/utils/logger";
import { decodeStoredUrl } from "@/lib/sanitize";
import { EmailTemplateType, SmsMessageSource } from "@prisma/client";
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
import { RELATED_ENTITY_PAYMENT } from "@/constants/notification-entities";
import { resolveSmsActorUserId } from "@/services/messaging/sms-actor";
import { normalizeSmsPhone } from "@/services/sms/hormuud.client";
import {
  parsePdfBase64,
  sanitizePdfFilename,
  type PdfAttachmentInput,
} from "@/utils/pdf-attachment";
import type {
  ChannelConfig,
  ChannelSendResult,
  ReminderChannel,
} from "./invoice-reminder.service";

export type ReceiptTemplateVars = {
  tenantName: string;
  paidAmount: string;
  remainingBalance: string;
  receiptNumber: string;
  invoiceNumber: string;
  property: string;
  unit: string;
  company: string;
  companyLogo: string;
  paymentDate: string;
  notes: string;
  year: string;
  periodLabel: string;
};

export type ReceiptContext = {
  payment: {
    id: string;
    receiptNumber: string;
    amount: number;
    paidAt: string;
    status: string;
    notes: string | null;
  };
  invoice: {
    id: string;
    invoiceNumber: string;
    balance: number;
  } | null;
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
  mergeVars: ReceiptTemplateVars;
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

export function renderReceiptTemplate(
  template: string,
  vars: ReceiptTemplateVars,
  options?: { escape?: boolean },
): string {
  return renderEmailTemplate(
    template,
    {
      tenantName: vars.tenantName,
      name: vars.tenantName,
      paidAmount: vars.paidAmount,
      amount: vars.paidAmount,
      remainingBalance: vars.remainingBalance,
      balance: vars.remainingBalance,
      receiptNumber: vars.receiptNumber,
      invoiceNumber: vars.invoiceNumber,
      property: vars.property,
      unit: vars.unit,
      unitLabel: vars.unit,
      company: vars.company,
      companyName: vars.company,
      companyLogo: vars.companyLogo,
      paymentDate: vars.paymentDate,
      date: vars.paymentDate,
      year: vars.year,
      notes: vars.notes,
      periodLabel: vars.periodLabel,
      period: vars.periodLabel,
    },
    { escape: options?.escape ?? /<[a-z][\s\S]*>/i.test(template) },
  );
}

function defaultReceiptTemplates(vars: ReceiptTemplateVars) {
  return {
    sms: `Hi {tenantName}, payment received: {paidAmount}. Remaining balance: {remainingBalance}. Receipt {receiptNumber}. - {company}`,
    whatsapp: `Hi {tenantName}! ✅\n\nThank you for your payment of *{paidAmount}*.\n\nRemaining balance: *{remainingBalance}*\nReceipt: {receiptNumber}\nInvoice: {invoiceNumber}\n\nYour receipt PDF is attached.\n\n{company}`,
    emailSubject: `Payment Receipt - {receiptNumber}`,
    emailBody: `<div style="font-family:Inter,system-ui,sans-serif;line-height:1.6;color:#0f172a;max-width:560px">
  <p>Dear {tenantName},</p>
  <p>Thank you for your payment. This confirms we received <strong>{paidAmount}</strong> on <strong>{paymentDate}</strong>.</p>
  <table style="width:100%;border-collapse:collapse;margin:16px 0">
    <tr><td style="padding:8px 0;color:#64748b">Receipt</td><td style="padding:8px 0;font-weight:600">{receiptNumber}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Invoice</td><td style="padding:8px 0">{invoiceNumber}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Amount paid</td><td style="padding:8px 0;font-weight:600;color:#059669">{paidAmount}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Remaining balance</td><td style="padding:8px 0;font-weight:600">{remainingBalance}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Property</td><td style="padding:8px 0">{property}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Unit</td><td style="padding:8px 0">{unit}</td></tr>
  </table>
  <p>Your payment receipt PDF is attached to this email.</p>
  <p style="color:#64748b;font-size:13px">— {company}</p>
</div>`,
  };
}

async function resolveChannelConfig(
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
): Promise<string | null> {
  const direct = contactPhone?.trim();
  if (direct) return direct;

  const tenant = await prisma.tenant.findFirst({
    where: { id: tenantId, companyId, isDeleted: false },
    select: { userId: true },
  });
  if (!tenant?.userId) return null;

  const user = await prisma.user.findFirst({
    where: { id: tenant.userId, companyId, isDeleted: false },
    select: { phone: true },
  });
  return user?.phone?.trim() || null;
}

export async function getPaymentReceiptContext(
  companyId: string,
  paymentId: string,
): Promise<ReceiptContext | null> {
  const payment = await prisma.financialPayment.findFirst({
    where: { id: paymentId, companyId, isDeleted: false },
    include: {
      tenant: {
        select: {
          id: true,
          displayName: true,
          contactEmail: true,
          contactPhone: true,
        },
      },
      unit: {
        select: {
          unitNumber: true,
          propertyId: true,
          building: { select: { name: true } },
        },
      },
      invoice: {
        select: {
          id: true,
          invoiceNumber: true,
          balance: true,
        },
      },
      company: { select: { name: true, currency: true, logo: true } },
    },
  });

  if (!payment) return null;

  const phone = await resolveTenantPhone(
    companyId,
    payment.tenant.id,
    payment.tenant.contactPhone,
  );
  const email = payment.tenant.contactEmail?.trim() || null;
  const remainingBalance = payment.invoice?.balance ?? 0;
  const paymentDate = formatDate(payment.paidAt);

  const vars: ReceiptTemplateVars = {
    tenantName: payment.tenant.displayName || "Tenant",
    paidAmount: formatAmount(payment.amount, payment.company.currency),
    remainingBalance: formatAmount(remainingBalance, payment.company.currency),
    receiptNumber: payment.receiptNumber,
    invoiceNumber: payment.invoice?.invoiceNumber || "—",
    property: await unitPlaceOf(prisma, payment.unit),
    unit: payment.unit?.unitNumber || "—",
    company: payment.company.name,
    companyLogo: decodeStoredUrl(payment.company.logo) || "",
    paymentDate,
    notes: payment.notes?.trim() || "",
    year: String(payment.paidAt.getFullYear() || new Date().getFullYear()),
    periodLabel: paymentDate,
  };

  const templates = defaultReceiptTemplates(vars);
  const activeEmail = await getActiveEmailTemplate(
    companyId,
    EmailTemplateType.RECEIPT,
  );
  if (activeEmail) {
    templates.emailSubject = activeEmail.subject;
    templates.emailBody = activeEmail.htmlBody;
  }
  const channels = await resolveChannelConfig(companyId, phone, email);

  return {
    payment: {
      id: payment.id,
      receiptNumber: payment.receiptNumber,
      amount: payment.amount,
      paidAt: payment.paidAt.toISOString(),
      status: payment.status,
      notes: payment.notes,
    },
    invoice: payment.invoice
      ? {
          id: payment.invoice.id,
          invoiceNumber: payment.invoice.invoiceNumber,
          balance: payment.invoice.balance,
        }
      : null,
    tenant: {
      id: payment.tenant.id,
      displayName: vars.tenantName,
      contactPhone: phone,
      contactEmail: email,
    },
    property: vars.property,
    unit: vars.unit,
    companyName: vars.company,
    companyLogo: vars.companyLogo,
    currency: payment.company.currency,
    mergeVars: vars,
    channels,
    templates: {
      sms: templates.sms,
      whatsapp: templates.whatsapp,
      emailSubject: templates.emailSubject,
      emailBody: templates.emailBody,
    },
    preview: {
      sms: renderReceiptTemplate(templates.sms, vars),
      whatsapp: renderReceiptTemplate(templates.whatsapp, vars),
      emailSubject: renderReceiptTemplate(templates.emailSubject, vars),
      emailBody: renderReceiptTemplate(templates.emailBody, vars),
    },
  };
}

export type SendPaymentReceiptInput = {
  companyId: string;
  paymentId: string;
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
};

export async function sendPaymentReceipt(
  input: SendPaymentReceiptInput,
): Promise<{ results: ChannelSendResult[] }> {
  const context = await getPaymentReceiptContext(
    input.companyId,
    input.paymentId,
  );
  if (!context) {
    throw new Error("Payment not found");
  }

  const vars: ReceiptTemplateVars = context.mergeVars;

  const smsBody = input.messages?.sms
    ? renderReceiptTemplate(input.messages.sms, vars)
    : context.preview.sms;
  const whatsappBody = input.messages?.whatsapp
    ? renderReceiptTemplate(input.messages.whatsapp, vars)
    : context.preview.whatsapp;
  const emailSubject = input.messages?.emailSubject
    ? renderReceiptTemplate(input.messages.emailSubject, vars)
    : context.preview.emailSubject;
  const emailBodyHtml = normalizeEmailHtmlBody(
    input.messages?.emailBody
      ? renderReceiptTemplate(input.messages.emailBody, vars)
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
        `Receipt-${context.payment.receiptNumber}.pdf`,
      )
    : `Receipt-${context.payment.receiptNumber}.pdf`;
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
          source: SmsMessageSource.MANUAL_NOTIFICATION,
          relatedEntityType: RELATED_ENTITY_PAYMENT,
          relatedEntityId: input.paymentId,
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
        relatedType: RELATED_ENTITY_PAYMENT,
        relatedId: input.paymentId,
      });
      if (!waResult.success) {
        logger.warn("Payment receipt WhatsApp send failed", {
          paymentId: input.paymentId,
          toPhone: phoneRaw,
          error: waResult.error,
        });
      }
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
        relatedType: RELATED_ENTITY_PAYMENT,
        relatedId: input.paymentId,
      });
      results.push(
        emailResult.success
          ? { channel, success: true }
          : { channel, success: false, error: emailResult.error },
      );
    }
  }

  return { results };
}
