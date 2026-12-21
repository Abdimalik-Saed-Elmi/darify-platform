import { SmsMessageSource } from "@prisma/client";
import { formatMoney } from "@/utils/money";
import { companyCurrency } from "@/services/company-currency";
import prisma from "@/lib/prisma";
import { unitPlaceName } from "@/utils/unit-place";
import { sendSmsLogged } from "@/services/sms/sms-outbound.service";
import { resolveUtilityResendConfig } from "@/services/integration/company-email";
import {
  sanitizePdfFilename,
  type PdfAttachmentInput,
} from "@/utils/pdf-attachment";
import { resolveWhatsAppScopeForUtility } from "@/services/utility/utility-integration-resolver";
import { resolveSmsActorUserId } from "@/services/messaging/sms-actor";
import { normalizeSmsPhone } from "@/services/sms/hormuud.client";
import {
  type ChannelSendResult,
  type ReminderChannel,
  renderReminderTemplate,
} from "@/services/financial/invoice-reminder.service";
import { normalizeEmailHtmlBody } from "@/services/integration/email-template.service";
import { getUnitPendingUtilityStatement } from "@/services/utility/utility-unit.service";
import {
  readPdfAttachment,
  resolveUtilityMessagingChannels,
  resolveUtilityTenantPhone,
  UtilityDeliveryRefused,
} from "@/services/utility/utility-bill-reminder.service";
import { unitServedByProviders } from "@/services/utility/utility-building.service";
import {
  sendEmailLogged,
  sendWhatsAppLogged,
} from "@/services/messaging/logged-send";
import { RELATED_ENTITY_UTILITY_UNIT_STATEMENT } from "@/constants/notification-entities";

export type UnitStatementReminderContext = {
  unit: {
    id: string;
    unitNumber: string;
    buildingName: string;
  };
  tenant: {
    id: string | null;
    displayName: string;
    contactPhone: string | null;
    contactEmail: string | null;
  };
  billCount: number;
  grandTotal: number;
  earliestDueDate: string | null;
  companyName: string;
  currency: string;
  channels: Awaited<ReturnType<typeof resolveUtilityMessagingChannels>>;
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
  billCount: string;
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

function renderStatementTemplate(template: string, vars: TemplateVars): string {
  const withBillCount = template.replace(/\{billCount\}/g, vars.billCount);
  return renderReminderTemplate(withBillCount, vars);
}

function statementTemplates() {
  return {
    sms: `Hi {tenantName}, service reminder: {amount} due ({billCount} bill(s)) for {unit} at {property}. Due {dueDate}. - {company}`,
    whatsapp: `Hi {tenantName}! 👋\n\nReminder: you have *{billCount}* unpaid service bill(s) totaling *{amount}* for unit *{unit}* at {property}.\n\nDue: *{dueDate}*\n\nPlease see the attached statement PDF for details.\n\nThank you,\n{company}`,
    emailSubject: `Service statement reminder — {unit}`,
    emailBody: `<div style="font-family:Inter,system-ui,sans-serif;line-height:1.6;color:#0f172a;max-width:560px">
  <p>Dear {tenantName},</p>
  <p>This is a reminder that you have <strong>{billCount}</strong> unpaid service bill(s) totaling <strong>{amount}</strong>.</p>
  <table style="width:100%;border-collapse:collapse;margin:16px 0">
    <tr><td style="padding:8px 0;color:#64748b">Property</td><td style="padding:8px 0">{property}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Unit</td><td style="padding:8px 0">{unit}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Amount due</td><td style="padding:8px 0;font-weight:600;color:#dc2626">{amount}</td></tr>
    <tr><td style="padding:8px 0;color:#64748b">Due date</td><td style="padding:8px 0">{dueDate}</td></tr>
  </table>
  <p>The combined service statement PDF is attached. Please arrange payment at your earliest convenience.</p>
  <p style="color:#64748b;font-size:13px">— {company}</p>
</div>`,
  };
}

export async function getUnitStatementReminderContext(
  utilityCompanyId: string,
  parentCompanyId: string,
  unitId: string,
  assignedUtilityCompanyIds: string[],
): Promise<UnitStatementReminderContext | null> {
  /*
   * THE BUILDING IS CHECKED HERE, in the service, and not only by a route: the statement carries the tenant's phone and
   * e-mail, and this function is what both the reminder context and the send read. A Unit in a Building none of the
   * login's providers serves is answered as not found, the same answer as another Company's Unit, so nothing about it
   * is revealed. A Unit with no Building (ADR-028) is served only by a provider with no Building restriction.
   */
  if (!(await unitServedByProviders(parentCompanyId, unitId, assignedUtilityCompanyIds))) return null;

  const statement = await getUnitPendingUtilityStatement(
    parentCompanyId,
    unitId,
    assignedUtilityCompanyIds,
  );
  if (!statement) return null;

  const utilityCompany = await prisma.utilityCompany.findFirst({
    where: { id: utilityCompanyId, isDeleted: false },
    select: { name: true },
  });
  if (!utilityCompany) return null;

  const tenantRow = statement.unit.tenant;
  let tenantUserId: string | null = null;
  if (tenantRow?.id) {
    const tenant = await prisma.tenant.findFirst({
      where: { id: tenantRow.id, companyId: parentCompanyId, isDeleted: false },
      select: { userId: true, contactEmail: true },
    });
    tenantUserId = tenant?.userId ?? null;
  }

  const phone = await resolveUtilityTenantPhone(
    parentCompanyId,
    tenantRow?.id ?? null,
    tenantRow?.contactPhone ?? null,
    tenantUserId,
  );
  const email =
    tenantRow?.contactEmail?.trim() ||
    null;

  const dueDates = statement.bills
    .map((b) => b.dueDate)
    .filter((d): d is Date => d != null)
    .map((d) => new Date(d).getTime());
  const earliestDue =
    dueDates.length > 0 ? new Date(Math.min(...dueDates)) : null;

  const vars: TemplateVars = {
    tenantName: tenantRow?.displayName?.trim() || "Tenant",
    amount: formatAmount(statement.totals.grandTotal, await companyCurrency(parentCompanyId)),
    dueDate: earliestDue ? formatDate(earliestDue) : "—",
    property: unitPlaceName(statement.unit),
    unit: statement.unit.unitNumber,
    billCount: String(statement.totals.billCount),
    invoiceNumber: `UNIT-${statement.unit.unitNumber}`,
    company: utilityCompany.name,
  };

  const templates = statementTemplates();
  const channels = await resolveUtilityMessagingChannels(
    utilityCompanyId,
    parentCompanyId,
    phone,
    email,
  );

  return {
    unit: {
      id: statement.unit.id,
      unitNumber: statement.unit.unitNumber,
      buildingName: unitPlaceName(statement.unit),
    },
    tenant: {
      id: tenantRow?.id ?? null,
      displayName: vars.tenantName,
      contactPhone: phone,
      contactEmail: email,
    },
    billCount: statement.totals.billCount,
    grandTotal: statement.totals.grandTotal,
    earliestDueDate: earliestDue?.toISOString() ?? null,
    companyName: utilityCompany.name,
    currency: "USD",
    channels,
    templates: {
      sms: templates.sms,
      whatsapp: templates.whatsapp,
      emailSubject: templates.emailSubject,
      emailBody: templates.emailBody,
    },
    preview: {
      sms: renderStatementTemplate(templates.sms, vars),
      whatsapp: renderStatementTemplate(templates.whatsapp, vars),
      emailSubject: renderStatementTemplate(templates.emailSubject, vars),
      emailBody: renderStatementTemplate(templates.emailBody, vars),
    },
  };
}

export type SendUnitPendingStatementInput = {
  utilityCompanyId: string;
  parentCompanyId: string;
  unitId: string;
  assignedUtilityCompanyIds: string[];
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

export async function sendUnitPendingStatement(
  input: SendUnitPendingStatementInput,
): Promise<{ results: ChannelSendResult[]; context: UnitStatementReminderContext }> {
  const context = await getUnitStatementReminderContext(
    input.utilityCompanyId,
    input.parentCompanyId,
    input.unitId,
    input.assignedUtilityCompanyIds,
  );
  if (!context) {
    throw new UtilityDeliveryRefused("Unit not found", 404);
  }
  // The statement is the provider's own unpaid bills on the Unit. With none there is no statement to send: not found.
  if (context.billCount < 1) {
    throw new UtilityDeliveryRefused(
      "Your service provider has no unpaid bills for this unit, so there is no statement to send. Nothing was sent.",
      404,
    );
  }

  const vars: TemplateVars = {
    tenantName: context.tenant.displayName,
    amount: formatAmount(context.grandTotal, await companyCurrency(input.parentCompanyId)),
    dueDate: context.earliestDueDate
      ? formatDate(new Date(context.earliestDueDate))
      : "—",
    property: context.unit.buildingName,
    unit: context.unit.unitNumber,
    billCount: String(context.billCount),
    invoiceNumber: `UNIT-${context.unit.unitNumber}`,
    company: context.companyName,
  };

  const smsBody = input.messages?.sms
    ? renderStatementTemplate(input.messages.sms, vars)
    : context.preview.sms;
  const whatsappBody = input.messages?.whatsapp
    ? renderStatementTemplate(input.messages.whatsapp, vars)
    : context.preview.whatsapp;
  const emailSubject = input.messages?.emailSubject
    ? renderStatementTemplate(input.messages.emailSubject, vars)
    : context.preview.emailSubject;
  const emailBodyHtml = normalizeEmailHtmlBody(
    input.messages?.emailBody
      ? renderStatementTemplate(input.messages.emailBody, vars)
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
        `Utility-Statement-${context.unit.unitNumber}.pdf`,
      )
    : `Utility-Statement-${context.unit.unitNumber}.pdf`;
  let pdfBuffer: Buffer | null = null;
  if (attachPdf && input.pdf?.base64) {
    pdfBuffer = readPdfAttachment(input.pdf.base64);
  }

  for (const channel of input.channels) {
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
          relatedEntityType: RELATED_ENTITY_UTILITY_UNIT_STATEMENT,
          relatedEntityId: input.unitId,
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
        relatedType: RELATED_ENTITY_UTILITY_UNIT_STATEMENT,
        relatedId: input.unitId,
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
          error:
            "Resend email is not configured — set up in Settings → Integrations",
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
        relatedType: RELATED_ENTITY_UTILITY_UNIT_STATEMENT,
        relatedId: input.unitId,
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
