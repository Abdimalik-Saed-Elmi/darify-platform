import { SmsMessageSource, type NotificationType } from "@prisma/client";
import prisma from "@/lib/prisma";
import { formatMoney } from "@/utils/money";
import { decodeStoredUrl } from "@/lib/sanitize";
import { sendSmsLogged } from "@/services/sms/sms-outbound.service";
import { resolveCompanyResendConfig } from "@/services/integration/company-email";
import {
  normalizeEmailHtmlBody,
  renderEmailTemplate,
} from "@/services/integration/email-template.service";
import {
  sendEmailLogged,
  sendWhatsAppLogged,
} from "@/services/messaging/logged-send";
import {
  resolveChannelConfig,
  type ChannelConfig,
  type ChannelSendResult,
  type ReminderChannel,
} from "@/services/financial/invoice-reminder.service";
import {
  parsePdfBase64,
  sanitizePdfFilename,
  type PdfAttachmentInput,
} from "@/utils/pdf-attachment";
import { resolveSmsActorUserId } from "@/services/messaging/sms-actor";
import { normalizeSmsPhone } from "@/services/sms/hormuud.client";
import {
  RELATED_ENTITY_OWNER_INVOICE,
  RELATED_ENTITY_OWNER_INVOICE_PAYMENT,
} from "@/constants/notification-entities";
import { unitCountLabel } from "./owner-invoice-rules";
import { OwnerInvoiceError, ownerInvoiceForScope, type BuildingScope } from "./owner-invoice.service";

/**
 * Sending Owner Invoices and Owner Invoice Payment Receipts to the Owner by
 * SMS / WhatsApp / email, like tenant Invoices and Receipts. The PDF is built
 * in the browser and arrives base64. Every send is logged as an
 * OutboundMessage (relatedType OWNER_INVOICE / OWNER_INVOICE_PAYMENT).
 */

export type OwnerMessageKind = "invoice" | "receipt";

export type OwnerMessageTemplates = {
  sms: string;
  whatsapp: string;
  emailSubject: string;
  emailBody: string;
};

export type OwnerMessageContext = {
  kind: OwnerMessageKind;
  documentNumber: string;
  owner: { id: string; name: string; phone: string | null; email: string | null };
  companyName: string;
  currency: string;
  mergeVars: Record<string, string>;
  channels: ChannelConfig;
  templates: OwnerMessageTemplates;
  preview: OwnerMessageTemplates;
  status: string;
};

function fmtDate(d: Date): string {
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function periodLabel(start: Date): string {
  return start.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function render(template: string, vars: Record<string, string>): string {
  return renderEmailTemplate(template, vars, {
    escape: /<[a-z][\s\S]*>/i.test(template),
  });
}

const EMAIL_WRAP = (inner: string) =>
  `<div style="font-family:Inter,system-ui,sans-serif;line-height:1.6;color:#0f172a;max-width:560px">${inner}<p style="color:#64748b;font-size:13px">— {company}</p></div>`;

export const OWNER_INVOICE_TEMPLATES: OwnerMessageTemplates = {
  sms: "Hi {ownerName}, owner invoice {invoiceNumber} for {period} ({units}) is {amount}, due {dueDate}. - {company}",
  whatsapp:
    "Hi {ownerName},\n\nYour owner service charge invoice *{invoiceNumber}* for *{period}* covers {units}.\n\nTotal: {totalAmount}\nBalance due: *{amount}*\nDue date: *{dueDate}*\n\nThe invoice PDF is attached.\n\nThank you,\n{company}",
  emailSubject: "Owner invoice {invoiceNumber} — {period}",
  emailBody: EMAIL_WRAP(`
  <p>Dear {ownerName},</p>
  <p>Please find attached your owner service charge invoice for <strong>{period}</strong>.</p>
  <table style="width:100%;border-collapse:collapse;margin:16px 0">
    <tr><td style="padding:6px 0;color:#64748b">Invoice</td><td style="padding:6px 0;font-weight:600">{invoiceNumber}</td></tr>
    <tr><td style="padding:6px 0;color:#64748b">Units</td><td style="padding:6px 0">{units}</td></tr>
    <tr><td style="padding:6px 0;color:#64748b">Total</td><td style="padding:6px 0">{totalAmount}</td></tr>
    <tr><td style="padding:6px 0;color:#64748b">Balance due</td><td style="padding:6px 0;font-weight:600;color:#dc2626">{amount}</td></tr>
    <tr><td style="padding:6px 0;color:#64748b">Due date</td><td style="padding:6px 0">{dueDate}</td></tr>
  </table>`),
};

export const OWNER_INVOICE_OVERDUE_TEMPLATES: Pick<
  OwnerMessageTemplates,
  "sms" | "emailSubject" | "emailBody"
> = {
  sms: "Hi {ownerName}, owner invoice {invoiceNumber} for {period} ({amount} outstanding) was due on {dueDate} and is now overdue. - {company}",
  emailSubject: "Overdue owner invoice {invoiceNumber}",
  emailBody: EMAIL_WRAP(`
  <p>Dear {ownerName},</p>
  <p>Your owner service charge invoice <strong>{invoiceNumber}</strong> for {period} was due on <strong>{dueDate}</strong>. <strong>{amount}</strong> is still outstanding.</p>
  <p>Please arrange payment as soon as possible.</p>`),
};

export const OWNER_RECEIPT_TEMPLATES: OwnerMessageTemplates = {
  sms: "Hi {ownerName}, we received {amount} ({paidFrom}) for owner invoice {invoiceNumber}. Receipt {receiptNumber}. Outstanding: {remainingBalance}. - {company}",
  whatsapp:
    "Hi {ownerName},\n\nThank you — we received *{amount}* ({paidFrom}) for owner invoice {invoiceNumber}.\n\nReceipt: *{receiptNumber}*\nDate: {paymentDate}\nOutstanding after this payment: *{remainingBalance}*\n\nThe receipt PDF is attached.\n\n{company}",
  emailSubject: "Receipt {receiptNumber} — owner invoice {invoiceNumber}",
  emailBody: EMAIL_WRAP(`
  <p>Dear {ownerName},</p>
  <p>Thank you for your payment. Your receipt is attached.</p>
  <table style="width:100%;border-collapse:collapse;margin:16px 0">
    <tr><td style="padding:6px 0;color:#64748b">Receipt</td><td style="padding:6px 0;font-weight:600">{receiptNumber}</td></tr>
    <tr><td style="padding:6px 0;color:#64748b">Owner invoice</td><td style="padding:6px 0">{invoiceNumber}</td></tr>
    <tr><td style="padding:6px 0;color:#64748b">Amount</td><td style="padding:6px 0;font-weight:600">{amount}</td></tr>
    <tr><td style="padding:6px 0;color:#64748b">Paid</td><td style="padding:6px 0">{paidFrom}</td></tr>
    <tr><td style="padding:6px 0;color:#64748b">Outstanding after</td><td style="padding:6px 0">{remainingBalance}</td></tr>
  </table>`),
};

function previewOf(t: OwnerMessageTemplates, vars: Record<string, string>) {
  return {
    sms: render(t.sms, vars),
    whatsapp: render(t.whatsapp, vars),
    emailSubject: render(t.emailSubject, vars),
    emailBody: render(t.emailBody, vars),
  };
}

/** With a manager's `scope`, the figures are the ones he is given of the invoice; those left out have no merge variable. */
export async function getOwnerInvoiceMessageContext(
  companyId: string,
  invoiceId: string,
  scope: BuildingScope = null,
): Promise<OwnerMessageContext> {
  const whole = await prisma.ownerInvoice.findFirst({
    where: { id: invoiceId, companyId },
    select: {
      invoiceNumber: true,
      periodStart: true,
      dueDate: true,
      unitCount: true,
      totalAmount: true,
      paidAmount: true,
      balance: true,
      status: true,
      lines: { select: { buildingId: true, amount: true } },
      owner: { select: { id: true, name: true, phone: true, email: true } },
      company: { select: { name: true, currency: true, logo: true } },
    },
  });
  if (!whole) throw new OwnerInvoiceError("Owner invoice not found", 404);
  const invoice = ownerInvoiceForScope(scope, whole, whole.lines);
  const c = invoice.company.currency;
  const vars: Record<string, string> = {
    ownerName: invoice.owner.name,
    name: invoice.owner.name,
    invoiceNumber: invoice.invoiceNumber,
    period: periodLabel(invoice.periodStart),
    periodLabel: periodLabel(invoice.periodStart),
    units: unitCountLabel(invoice.unitCount),
    ...(invoice.balance != null && { amount: formatMoney(invoice.balance, c), remainingBalance: formatMoney(invoice.balance, c) }),
    totalAmount: formatMoney(invoice.totalAmount, c),
    ...(invoice.paidAmount != null && { paidAmount: formatMoney(invoice.paidAmount, c) }),
    dueDate: fmtDate(invoice.dueDate),
    company: invoice.company.name,
    companyName: invoice.company.name,
    companyLogo: decodeStoredUrl(invoice.company.logo) || "",
    year: String(invoice.periodStart.getUTCFullYear()),
  };
  const phone = invoice.owner.phone?.trim() || null;
  const email = invoice.owner.email?.trim() || null;
  return {
    kind: "invoice",
    documentNumber: invoice.invoiceNumber,
    owner: { id: invoice.owner.id, name: invoice.owner.name, phone, email },
    companyName: invoice.company.name,
    currency: c,
    mergeVars: vars,
    channels: await resolveChannelConfig(companyId, phone, email),
    templates: OWNER_INVOICE_TEMPLATES,
    preview: previewOf(OWNER_INVOICE_TEMPLATES, vars),
    status: invoice.status,
  };
}

export async function getOwnerReceiptMessageContext(
  companyId: string,
  paymentId: string,
): Promise<OwnerMessageContext> {
  const payment = await prisma.ownerInvoicePayment.findFirst({
    where: { id: paymentId, companyId },
    select: {
      amount: true,
      source: true,
      paidAt: true,
      receiptNumber: true,
      invoiceBalanceAfter: true,
      isCancelled: true,
      paymentMethod: { select: { name: true } },
      account: { select: { name: true } },
      owner: { select: { id: true, name: true, phone: true, email: true } },
      ownerInvoice: { select: { invoiceNumber: true, periodStart: true } },
      company: { select: { name: true, currency: true, logo: true } },
    },
  });
  if (!payment) throw new OwnerInvoiceError("Owner invoice payment not found", 404);
  const c = payment.company.currency;
  const paidFrom =
    payment.source === "OWNER_BALANCE"
      ? "paid from your owner balance"
      : [payment.paymentMethod?.name, payment.account?.name].filter(Boolean).join(" · ") ||
        "cash / bank";
  const vars: Record<string, string> = {
    ownerName: payment.owner.name,
    name: payment.owner.name,
    receiptNumber: payment.receiptNumber,
    invoiceNumber: payment.ownerInvoice.invoiceNumber,
    period: periodLabel(payment.ownerInvoice.periodStart),
    amount: formatMoney(payment.amount, c),
    paidFrom,
    paymentDate: fmtDate(payment.paidAt),
    remainingBalance: formatMoney(payment.invoiceBalanceAfter, c),
    company: payment.company.name,
    companyName: payment.company.name,
    companyLogo: decodeStoredUrl(payment.company.logo) || "",
    year: String(payment.paidAt.getUTCFullYear()),
  };
  const phone = payment.owner.phone?.trim() || null;
  const email = payment.owner.email?.trim() || null;
  return {
    kind: "receipt",
    documentNumber: payment.receiptNumber,
    owner: { id: payment.owner.id, name: payment.owner.name, phone, email },
    companyName: payment.company.name,
    currency: c,
    mergeVars: vars,
    channels: await resolveChannelConfig(companyId, phone, email),
    templates: OWNER_RECEIPT_TEMPLATES,
    preview: previewOf(OWNER_RECEIPT_TEMPLATES, vars),
    status: payment.isCancelled ? "CANCELLED" : "ACTIVE",
  };
}

export type SendOwnerMessageInput = {
  companyId: string;
  kind: OwnerMessageKind;
  /** Owner Invoice id (invoice) or Owner Invoice Payment id (receipt). */
  id: string;
  sentByUserId?: string | null;
  channels: ReminderChannel[];
  toPhone?: string;
  toEmail?: string;
  attachPdf?: boolean;
  pdf?: PdfAttachmentInput;
  messages?: Partial<OwnerMessageTemplates>;
  source?: SmsMessageSource;
  notificationType?: NotificationType;
};

export async function sendOwnerMessage(
  input: SendOwnerMessageInput,
): Promise<{ results: ChannelSendResult[] }> {
  const ctx =
    input.kind === "invoice"
      ? await getOwnerInvoiceMessageContext(input.companyId, input.id)
      : await getOwnerReceiptMessageContext(input.companyId, input.id);

  if (ctx.status === "CANCELLED") {
    throw new OwnerInvoiceError(
      input.kind === "invoice"
        ? "Cannot send a cancelled owner invoice"
        : "Cannot send the receipt of a cancelled payment",
    );
  }

  const vars = ctx.mergeVars;
  const pick = (key: keyof OwnerMessageTemplates) =>
    input.messages?.[key] ? render(input.messages[key]!, vars) : ctx.preview[key];
  const smsBody = pick("sms");
  const whatsappBody = pick("whatsapp");
  const emailSubject = pick("emailSubject");
  const emailBody = normalizeEmailHtmlBody(pick("emailBody"));

  const relatedType =
    input.kind === "invoice"
      ? RELATED_ENTITY_OWNER_INVOICE
      : RELATED_ENTITY_OWNER_INVOICE_PAYMENT;
  const fallbackName =
    input.kind === "invoice"
      ? `Owner-Invoice-${ctx.documentNumber}.pdf`
      : `Owner-Receipt-${ctx.documentNumber}.pdf`;

  const attachPdf = input.attachPdf !== false;
  const pdfFilename = input.pdf
    ? sanitizePdfFilename(input.pdf.filename, fallbackName)
    : fallbackName;
  let pdfBuffer: Buffer | null = null;
  if (attachPdf && input.pdf?.base64) {
    pdfBuffer = parsePdfBase64(input.pdf.base64);
  }

  const phoneRaw = input.toPhone?.trim() || ctx.owner.phone || null;
  const normalizedPhone = phoneRaw ? normalizeSmsPhone(phoneRaw) : null;
  const emailTo = input.toEmail?.trim() || ctx.owner.email || null;
  const smsActorId = await resolveSmsActorUserId(input.companyId, input.sentByUserId);

  const results: ChannelSendResult[] = [];
  const noPhone = (channel: ReminderChannel): ChannelSendResult => ({
    channel,
    success: false,
    error: phoneRaw ? "Invalid phone number format" : "No phone number provided",
  });

  for (const channel of input.channels) {
    if (channel === "sms") {
      if (!ctx.channels.sms.configured) {
        results.push({ channel, success: false, error: "SMS is not configured for this company" });
      } else if (!normalizedPhone) {
        results.push(noPhone(channel));
      } else if (!smsActorId) {
        results.push({ channel, success: false, error: "No admin user available to send SMS" });
      } else {
        try {
          const r = await sendSmsLogged({
            companyId: input.companyId,
            createdById: smsActorId,
            toPhoneRaw: phoneRaw!,
            body: smsBody,
            userId: ctx.owner.id,
            source: input.source ?? SmsMessageSource.MANUAL_NOTIFICATION,
            notificationType: input.notificationType,
            relatedEntityType: relatedType,
            relatedEntityId: input.id,
          });
          results.push({
            channel,
            success: r.status === "SENT",
            error: r.failureReason ?? undefined,
          });
        } catch (err) {
          results.push({
            channel,
            success: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      continue;
    }

    if (channel === "whatsapp") {
      if (!ctx.channels.whatsapp.configured) {
        results.push({ channel, success: false, error: "WhatsApp is not connected for this company" });
        continue;
      }
      if (!normalizedPhone) {
        results.push(noPhone(channel));
        continue;
      }
      const r = await sendWhatsAppLogged({
        companyId: input.companyId,
        sentById: input.sentByUserId,
        scope: { type: "company", companyId: input.companyId },
        to: phoneRaw!,
        body: whatsappBody,
        document:
          attachPdf && pdfBuffer && input.pdf?.base64
            ? { base64: input.pdf.base64, filename: pdfFilename }
            : undefined,
        relatedType,
        relatedId: input.id,
      });
      results.push(r.success ? { channel, success: true } : { channel, success: false, error: r.error });
      continue;
    }

    if (channel === "email") {
      if (!ctx.channels.email.configured) {
        results.push({ channel, success: false, error: "Resend email is not configured for this company" });
        continue;
      }
      if (!emailTo) {
        results.push({ channel, success: false, error: "No email address provided" });
        continue;
      }
      const r = await sendEmailLogged({
        companyId: input.companyId,
        sentById: input.sentByUserId,
        config: await resolveCompanyResendConfig(input.companyId),
        to: emailTo,
        subject: emailSubject,
        html: emailBody,
        attachments:
          attachPdf && pdfBuffer
            ? [{ filename: pdfFilename, content: pdfBuffer, contentType: "application/pdf" }]
            : undefined,
        relatedType,
        relatedId: input.id,
      });
      results.push(r.success ? { channel, success: true } : { channel, success: false, error: r.error });
    }
  }

  return { results };
}
