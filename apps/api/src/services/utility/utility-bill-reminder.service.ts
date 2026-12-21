import type { Prisma } from "@prisma/client";
import { formatMoney } from "@/utils/money";
import { companyCurrency } from "@/services/company-currency";
import { SmsMessageSource } from "@prisma/client";
import prisma from "@/lib/prisma";
import { isSmsCryptoConfigured } from "@/utils/sms-credentials-crypto";
import { sendSmsLogged } from "@/services/sms/sms-outbound.service";
import {
  isUtilityEmailConfigured,
  resolveUtilityResendConfig,
} from "@/services/integration/company-email";
import {
  parsePdfBase64,
  sanitizePdfFilename,
  type PdfAttachmentInput,
} from "@/utils/pdf-attachment";
import {
  sendEmailLogged,
  sendWhatsAppLogged,
} from "@/services/messaging/logged-send";
import { RELATED_ENTITY_UTILITY_BILL } from "@/constants/notification-entities";
import { resolveWhatsAppScopeForUtility } from "@/services/utility/utility-integration-resolver";
import { resolveSmsActorUserId } from "@/services/messaging/sms-actor";
import { normalizeSmsPhone } from "@/services/sms/hormuud.client";
import {
  type ChannelConfig,
  type ChannelSendResult,
  type ReminderChannel,
  renderReminderTemplate,
} from "@/services/financial/invoice-reminder.service";
import { normalizeEmailHtmlBody } from "@/services/integration/email-template.service";

/**
 * A delivery refused for a reason the sender can act on: a bill or Unit not found or out of the provider's scope (404),
 * a bill not in a state to send, nothing to send, or an attachment that is not a PDF (400). Nothing has been sent when it
 * is thrown. The routes answer it with its own status and words; anything else thrown on these paths is a fault and stays
 * a 500. The shape of `UtilityChargeError`.
 */
export class UtilityDeliveryRefused extends Error {
  constructor(message: string, public readonly status: 400 | 404 = 400) {
    super(message);
    this.name = "UtilityDeliveryRefused";
  }
}

/** The PDF to attach, read before anything is sent; one that is not a PDF is refused in its own words (400). */
export function readPdfAttachment(base64: string): Buffer {
  try {
    return parsePdfBase64(base64);
  } catch (err) {
    const said = err instanceof Error && err.message ? err.message : "The PDF attachment could not be read";
    throw new UtilityDeliveryRefused(`${said.endsWith(".") ? said : `${said}.`} Nothing was sent.`);
  }
}

/** Why a reminder is not sent for a bill in this state: only a bill sent and unpaid is reminded of. */
function reminderRefusal(status: string): string {
  if (status === "DRAFT") {
    return "This bill has not been sent yet, so there is nothing to remind the tenant of. Send the bill instead. Nothing was sent.";
  }
  if (status === "PAID") return "This bill is paid, so no reminder is sent. Nothing was sent.";
  if (status === "CANCELLED") return "This bill is cancelled, so no reminder is sent. Nothing was sent.";
  return "A reminder is sent only for a bill that has been sent and is unpaid. Nothing was sent.";
}

export type UtilityBillReminderContext = {
  bill: {
    id: string;
    billNumber: string;
    totalAmount: number;
    dueDate: string;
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
  currency: string;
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

type TemplateVars = {
  tenantName: string;
  amount: string;
  dueDate: string;
  property: string;
  unit: string;
  invoiceNumber: string;
  company: string;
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

function utilityTemplates(vars: TemplateVars) {
  return {
    sms: `Hi {tenantName}, service bill reminder: {amount} due {dueDate} for {unit} at {property}. Bill #{invoiceNumber}. - {company}`,
    whatsapp: `Hi {tenantName}! 👋\n\nReminder: your service bill of *{amount}* is due on *{dueDate}* for unit *{unit}* at {property}.\n\nBill: #{invoiceNumber}\n\nThank you,\n{company}`,
    emailSubject: `Service Bill Reminder - #{invoiceNumber}`,
    emailBody: `<div style="font-family:Inter,system-ui,sans-serif;line-height:1.6;color:#0f172a;max-width:560px">
  <p>Dear {tenantName},</p>
  <p>This is a reminder that your service bill of <strong>{amount}</strong> is due on <strong>{dueDate}</strong>.</p>
  <table style="width:100%;border-collapse:collapse;margin:16px 0">
    <tr><td style="padding:8px 0;color:#64748b">Bill</td><td style="padding:8px 0;font-weight:600">#{invoiceNumber}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Property</td><td style="padding:8px 0">{property}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Unit</td><td style="padding:8px 0">{unit}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Amount due</td><td style="padding:8px 0;font-weight:600;color:#dc2626">{amount}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Due date</td><td style="padding:8px 0">{dueDate}</td></tr>
  </table>
  <p>Please arrange payment at your earliest convenience.</p>
  <p style="color:#64748b;font-size:13px">— {company}</p>
</div>`,
  };
}

function utilitySendTemplates(vars: TemplateVars) {
  return {
    sms: `Hi {tenantName}, your service bill of {amount} is due {dueDate} for {unit} at {property}. Bill #{invoiceNumber}. - {company}`,
    whatsapp: `Hi {tenantName}! 👋\n\nYour service bill of *{amount}* is due on *{dueDate}* for unit *{unit}* at {property}.\n\nBill: #{invoiceNumber}\n\nPlease see the attached bill PDF for details.\n\nThank you,\n{company}`,
    emailSubject: `Service Bill - #{invoiceNumber}`,
    emailBody: `<div style="font-family:Inter,system-ui,sans-serif;line-height:1.6;color:#0f172a;max-width:560px">
  <p>Dear {tenantName},</p>
  <p>Please find your service bill of <strong>{amount}</strong> due on <strong>{dueDate}</strong>.</p>
  <table style="width:100%;border-collapse:collapse;margin:16px 0">
    <tr><td style="padding:8px 0;color:#64748b">Bill</td><td style="padding:8px 0;font-weight:600">#{invoiceNumber}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Property</td><td style="padding:8px 0">{property}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Unit</td><td style="padding:8px 0">{unit}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Amount due</td><td style="padding:8px 0;font-weight:600;color:#dc2626">{amount}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Due date</td><td style="padding:8px 0">{dueDate}</td></tr>
  </table>
  <p>The bill PDF is attached to this email. Please arrange payment at your earliest convenience.</p>
  <p style="color:#64748b;font-size:13px">— {company}</p>
</div>`,
  };
}

export async function resolveUtilityMessagingChannels(
  utilityCompanyId: string,
  parentCompanyId: string,
  phone: string | null,
  email: string | null,
): Promise<ChannelConfig> {
  const utilityCompany = await prisma.utilityCompany.findUnique({
    where: { id: utilityCompanyId },
    select: { isOwnCompanyUtility: true },
  });
  const isInternal = utilityCompany?.isOwnCompanyUtility ?? false;

  const [utilitySms, utilityWa, utilityEmail, companySms, companyWa, companyEmail] =
    await Promise.all([
      prisma.utilityCompanySmsSettings.findUnique({ where: { utilityCompanyId } }),
      prisma.utilityCompanyWhatsAppSettings.findUnique({ where: { utilityCompanyId } }),
      prisma.utilityCompanyIntegrationSettings.findUnique({ where: { utilityCompanyId } }),
      isInternal
        ? prisma.companySmsSettings.findUnique({ where: { companyId: parentCompanyId } })
        : Promise.resolve(null),
      isInternal
        ? prisma.companyWhatsAppSettings.findUnique({ where: { companyId: parentCompanyId } })
        : Promise.resolve(null),
      isInternal
        ? prisma.companySettings.findUnique({
            where: { companyId: parentCompanyId },
            select: { resendApiKeyEncrypted: true, emailAddress: true },
          })
        : Promise.resolve(null),
    ]);

  const smsSettings = isInternal ? utilitySms ?? companySms : utilitySms;
  const waSettings = isInternal ? utilityWa ?? companyWa : utilityWa;
  const emailSettings = isInternal ? utilityEmail ?? companyEmail : utilityEmail;

  const smsConfigured = Boolean(
    isSmsCryptoConfigured() && smsSettings?.apiPasswordEncrypted,
  );
  const whatsappConfigured = Boolean(
    waSettings?.webStatus === "ready" && waSettings.enabled !== false,
  );
  const emailConfigured = isUtilityEmailConfigured(
    emailSettings ?? { resendApiKeyEncrypted: null, emailAddress: null },
  );

  return {
    sms: { configured: smsConfigured, hasPhone: Boolean(phone?.trim()) },
    whatsapp: {
      configured: whatsappConfigured,
      hasPhone: Boolean(phone?.trim()),
    },
    email: { configured: emailConfigured, hasEmail: Boolean(email?.trim()) },
  };
}

export async function resolveUtilityTenantPhone(
  companyId: string,
  tenantId: string | null,
  contactPhone: string | null,
  userId: string | null,
): Promise<string | null> {
  const direct = contactPhone?.trim();
  if (direct) return direct;
  if (!tenantId && !userId) return null;

  if (tenantId) {
    const tenant = await prisma.tenant.findFirst({
      where: { id: tenantId, companyId, isDeleted: false },
      select: { contactPhone: true, userId: true },
    });
    if (tenant?.contactPhone?.trim()) return tenant.contactPhone.trim();
    if (tenant?.userId) userId = tenant.userId;
  }

  if (!userId) return null;
  const user = await prisma.user.findFirst({
    where: { id: userId, companyId, isDeleted: false },
    select: { phone: true },
  });
  return user?.phone?.trim() || null;
}

export async function getUtilityBillReminderContext(
  utilityCompanyId: string,
  parentCompanyId: string,
  billId: string,
): Promise<UtilityBillReminderContext | null> {
  return buildUtilityBillDeliveryContext(
    utilityCompanyId,
    parentCompanyId,
    billId,
    "reminder",
  );
}

export async function getUtilityBillSendContext(
  utilityCompanyId: string,
  parentCompanyId: string,
  billId: string,
): Promise<UtilityBillReminderContext | null> {
  return buildUtilityBillDeliveryContext(
    utilityCompanyId,
    parentCompanyId,
    billId,
    "send",
  );
}

async function buildUtilityBillDeliveryContext(
  utilityCompanyId: string,
  parentCompanyId: string,
  billId: string,
  mode: "send" | "reminder",
): Promise<UtilityBillReminderContext | null> {
  const bill = await prisma.utilityBill.findFirst({
    where: { id: billId, utilityCompanyId },
    include: {
      utilityCustomer: {
        select: {
          id: true,
          customerName: true,
          tenantId: true,
        },
      },
      utilityCompany: { select: { name: true } },
      unit: {
        select: {
          unitNumber: true,
          building: { select: { name: true } },
        },
      },
    },
  });

  if (!bill) return null;

  let tenantPhone: string | null = null;
  let tenantEmail: string | null = null;
  let tenantUserId: string | null = null;
  let tenantName: string | null = null;
  // The Tenant stamped on the bill owes it — not whoever the customer points at now.
  const billTenantId = bill.tenantId ?? bill.utilityCustomer.tenantId;

  if (billTenantId) {
    const tenant = await prisma.tenant.findFirst({
      where: { id: billTenantId, isDeleted: false },
      select: {
        id: true,
        displayName: true,
        contactPhone: true,
        contactEmail: true,
        userId: true,
      },
    });
    if (tenant) {
      tenantPhone = tenant.contactPhone;
      tenantEmail = tenant.contactEmail;
      tenantUserId = tenant.userId;
      tenantName = tenant.displayName;
    }
  }

  const phone = await resolveUtilityTenantPhone(
    parentCompanyId,
    billTenantId,
    tenantPhone,
    tenantUserId,
  );
  const email = tenantEmail?.trim() || null;

  const property = bill.unit?.building?.name ?? "";
  const unit = bill.unit?.unitNumber ?? bill.utilityCustomer.customerName;
  const dueDate = bill.dueDate ?? bill.issueDate;

  const vars: TemplateVars = {
    tenantName: tenantName ?? bill.utilityCustomer.customerName,
    amount: formatAmount(bill.totalAmount, await companyCurrency(parentCompanyId)),
    dueDate: formatDate(dueDate),
    property,
    unit,
    invoiceNumber: bill.billNumber,
    company: bill.utilityCompany.name,
  };

  const templates =
    mode === "send" ? utilitySendTemplates(vars) : utilityTemplates(vars);
  const channels = await resolveUtilityMessagingChannels(
    utilityCompanyId,
    parentCompanyId,
    phone,
    email,
  );

  return {
    bill: {
      id: bill.id,
      billNumber: bill.billNumber,
      totalAmount: bill.totalAmount,
      dueDate: dueDate.toISOString(),
      status: bill.status,
    },
    tenant: {
      id: billTenantId ?? bill.utilityCustomer.id,
      displayName: vars.tenantName,
      contactPhone: phone,
      contactEmail: email,
    },
    property: vars.property,
    unit: vars.unit,
    companyName: vars.company,
    currency: "USD",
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

export type SendUtilityBillReminderInput = {
  utilityCompanyId: string;
  parentCompanyId: string;
  billId: string;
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

export type SendUtilityBillInput = SendUtilityBillReminderInput;

type DeliverUtilityBillOptions = SendUtilityBillReminderInput & {
  mode: "send" | "reminder";
};

async function deliverUtilityBillChannels(
  input: DeliverUtilityBillOptions,
): Promise<{ results: ChannelSendResult[]; context: UtilityBillReminderContext }> {
  const context = await buildUtilityBillDeliveryContext(
    input.utilityCompanyId,
    input.parentCompanyId,
    input.billId,
    input.mode,
  );
  if (!context) {
    throw new UtilityDeliveryRefused("Bill not found", 404);
  }

  if (input.mode === "reminder" && context.bill.status !== "SENT") {
    throw new UtilityDeliveryRefused(reminderRefusal(context.bill.status));
  }
  if (
    input.mode === "send" &&
    !["DRAFT", "SENT"].includes(context.bill.status)
  ) {
    throw new UtilityDeliveryRefused("Only draft or sent bills can be delivered to the tenant");
  }

  const vars: TemplateVars = {
    tenantName: context.tenant.displayName,
    amount: formatAmount(context.bill.totalAmount, await companyCurrency(input.parentCompanyId)),
    dueDate: formatDate(new Date(context.bill.dueDate)),
    property: context.property,
    unit: context.unit,
    invoiceNumber: context.bill.billNumber,
    company: context.companyName,
  };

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
    input.parentCompanyId,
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
        `Bill-${context.bill.billNumber}.pdf`,
      )
    : `Bill-${context.bill.billNumber}.pdf`;
  let pdfBuffer: Buffer | null = null;
  if (attachPdf && input.pdf?.base64) {
    pdfBuffer = readPdfAttachment(input.pdf.base64);
  }

  for (const channel of input.channels) {
    /*
     * RE-READ BEFORE EVERY MESSAGE (ticket 90). The status check above ran against a read made
     * before the templates, the SMS actor and the earlier channels - each an await in which the
     * cancel route can land. Asking the database again immediately before each send shrinks the
     * window in which a cancelled bill can still get a message to this one round trip plus the
     * provider call; it cannot close it, because a message already handed to a provider cannot be
     * recalled. The STATUS is protected completely, by the conditional write in
     * `sendUtilityBillToTenant`, not by this.
     */
    const stopped = await whyUtilityBillIsNoLongerDeliverable(input.billId, input.utilityCompanyId, input.mode);
    if (stopped) {
      for (const rest of input.channels.slice(results.length)) {
        results.push({ channel: rest, success: false, error: stopped });
      }
      break;
    }

    if (channel === "sms") {
      if (!context.channels.sms.configured) {
        results.push({
          channel,
          success: false,
          error: "SMS is not configured — set up SMS in Settings → Integrations",
        });
        continue;
      }
      if (!normalizedPhone) {
        results.push({
          channel,
          success: false,
          error: phoneRaw ? "Invalid phone number format" : "No phone number",
        });
        continue;
      }
      if (!smsActorId) {
        results.push({
          channel,
          success: false,
          error: "No user available to send SMS",
        });
        continue;
      }
      try {
        const smsResult = await sendSmsLogged({
          companyId: input.parentCompanyId,
          utilityCompanyId: input.utilityCompanyId,
          createdById: smsActorId,
          toPhoneRaw: phoneRaw!,
          body: smsBody,
          buildingId: undefined,
          source: SmsMessageSource.MANUAL_NOTIFICATION,
          relatedEntityType: RELATED_ENTITY_UTILITY_BILL,
          relatedEntityId: input.billId,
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
          error: "WhatsApp is not connected — set up in Settings → Integrations",
        });
        continue;
      }
      if (!normalizedPhone) {
        results.push({
          channel,
          success: false,
          error: phoneRaw ? "Invalid phone number format" : "No phone number",
        });
        continue;
      }
      const utilityCompany = await prisma.utilityCompany.findUnique({
        where: { id: input.utilityCompanyId },
        select: { isOwnCompanyUtility: true },
      });
      const scope = await resolveWhatsAppScopeForUtility(
        input.utilityCompanyId,
        input.parentCompanyId,
        utilityCompany?.isOwnCompanyUtility ?? false,
      );
      const waResult = await sendWhatsAppLogged({
        companyId: input.parentCompanyId,
        sentById: input.sentByUserId,
        scope,
        to: phoneRaw!,
        body: whatsappBody,
        document:
          attachPdf && pdfBuffer && input.pdf?.base64
            ? { base64: input.pdf.base64, filename: pdfFilename }
            : undefined,
        relatedType: RELATED_ENTITY_UTILITY_BILL,
        relatedId: input.billId,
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
          error: "Resend email is not configured — set up in Settings → Integrations",
        });
        continue;
      }
      if (!emailRaw) {
        results.push({ channel, success: false, error: "No email address" });
        continue;
      }
      const emailResult = await sendEmailLogged({
        companyId: input.parentCompanyId,
        sentById: input.sentByUserId,
        config: await resolveUtilityResendConfig(input.utilityCompanyId),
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
        relatedType: RELATED_ENTITY_UTILITY_BILL,
        relatedId: input.billId,
      });
      results.push(
        emailResult.success
          ? { channel, success: true }
          : { channel, success: false, error: emailResult.error },
      );
    }
  }

  return { results, context };
}

export async function sendUtilityBillReminder(
  input: SendUtilityBillReminderInput,
): Promise<{ results: ChannelSendResult[] }> {
  const { results } = await deliverUtilityBillChannels({
    ...input,
    mode: "reminder",
  });
  return { results };
}

export async function sendUtilityBillToTenant(
  input: SendUtilityBillInput,
): Promise<{ results: ChannelSendResult[]; statusWritten: boolean }> {
  const { results } = await deliverUtilityBillChannels({
    ...input,
    mode: "send",
  });

  let statusWritten = false;
  if (results.some((r) => r.success)) {
    statusWritten = await markUtilityBillSentIfStillSendable(input.billId);
  }

  return { results, statusWritten };
}

/*
 * ── TICKET 90: THE STATUS THAT WAS CHECKED GOES IN THE WHERE ─────────────────────────────────────
 *
 * The send checked DRAFT-or-SENT, then sent the messages, then wrote `status: SENT` BY ID. The cancel
 * route writes `status: CANCELLED, isVoided: true` together, so a cancel landing in between was
 * overwritten back to SENT while `isVoided` stayed true: a live bill the one-live-bill index (ticket
 * 81, filter `isVoided: false`) does not cover. Measured red on a real mongod before this change:
 * `{ status: 'SENT', isVoided: true }`.
 *
 * So the write carries its own precondition, the house pattern `markUtilityBillPaid` already uses:
 * `updateMany` with the state in the `where`, and a count of 0 means the cancel won and nothing is
 * written. There is no window left: Mongo applies the filter and the update to one document
 * atomically, and so does PostgreSQL.
 *
 * THE WHERE NAMES THE STATUS AND NOT `isVoided`, and that was measured, not assumed. A legacy bill may
 * have no `isVoided` at all, and the owner's ruling is that a missing field and an explicit null are
 * the same thing - not set, so not voided. On a real mongod (this file's mongo test) Prisma's
 * `isVoided: false`, `isVoided: { not: true }` and `NOT: { isVoided: true }` ALL skip a document that
 * lacks the field, and `isSet` is refused on a required field - so any `isVoided` arm in this where
 * would refuse to send every legacy bill. The status is enough to close the race: the ONLY writer that
 * sets `isVoided: true` is the cancel route, and it writes `status: CANCELLED` in the same atomic
 * update, so a bill still DRAFT or SENT was not cancelled. This write never touches `isVoided`, so it
 * cannot make the pair disagree: it can only turn a not-voided DRAFT/SENT bill into a not-voided SENT
 * one.
 *
 * The write does not set `isVoided: false` either. That would pull a legacy row into the partial
 * unique index, and a pre-existing duplicate for its unit and period would then fail an ordinary send.
 */
const SENDABLE_STATUSES = ["DRAFT", "SENT"] as const;

export async function markUtilityBillSentIfStillSendable(billId: string): Promise<boolean> {
  const claimed = await prisma.utilityBill.updateMany({
    where: {
      id: billId,
      status: { in: [...SENDABLE_STATUSES] },
    },
    data: { status: "SENT", sentAt: new Date() },
  });
  return claimed.count === 1;
}

/*
 * TICKET 96: SAY WHY THE SEND STOPPED. Ticket 90's re-read answered "still deliverable?" with a yes or
 * no, and every no was worded as a cancel. But a bill also stops being sendable when it is recorded as
 * PAID in the meantime (mark-paid is a conditional write from DRAFT/SENT), and telling a provider "this
 * bill was cancelled" about a bill that was just paid is wrong in the one place they look. So the
 * re-read returns the status, and the reason names it. `null` means: still deliverable, carry on.
 */
async function whyUtilityBillIsNoLongerDeliverable(
  billId: string,
  utilityCompanyId: string,
  mode: "send" | "reminder",
): Promise<string | null> {
  const bill = await prisma.utilityBill.findFirst({
    where: { id: billId, utilityCompanyId },
    select: { status: true },
  });
  const deliverable: readonly string[] = mode === "reminder" ? ["SENT"] : SENDABLE_STATUSES;
  if (bill && deliverable.includes(bill.status)) return null;
  if (bill?.status === "PAID") {
    return mode === "reminder"
      ? "This bill was recorded as paid while the reminder was being sent. Nothing more was sent."
      : "This bill was recorded as paid while it was being sent. Nothing more was sent.";
  }
  return "This bill was cancelled while it was being sent. Nothing more was sent.";
}
