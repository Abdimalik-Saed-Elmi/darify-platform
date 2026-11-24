import { NotificationType, SmsMessageSource } from "@prisma/client";
import prisma from "@/lib/prisma";
import { sendInvoiceReminder } from "@/services/financial/invoice-reminder.service";
import {
  loadAttemptedSends,
  recordAutomatedAttempt,
  type AutomatedChannels,
} from "@/services/messaging/automated-message.service";
import { planAutomatedSends } from "@/services/messaging/automated-message-plan";

/** Message text for automated Invoice Reminders — worded for any Invoice (rent, utilities, or both). */
const TEMPLATES = {
  due: {
    sms: "Hi {tenantName}, reminder: invoice {invoiceNumber} of {amount} for {unit} at {property} is due on {dueDate}. - {company}",
    emailSubject: "Payment due {dueDate} - {invoiceNumber}",
    emailBody: `<div style="font-family:Inter,system-ui,sans-serif;line-height:1.6;color:#0f172a;max-width:560px">
  <p>Dear {tenantName},</p>
  <p>This is a reminder that <strong>{amount}</strong> is due on <strong>{dueDate}</strong> for unit {unit} at {property} (invoice {invoiceNumber}).</p>
  <p style="color:#64748b;font-size:13px">— {company}</p>
</div>`,
  },
  overdue: {
    sms: "Hi {tenantName}, invoice {invoiceNumber} of {amount} for {unit} at {property} was due on {dueDate} and is now overdue. Please pay as soon as possible. - {company}",
    emailSubject: "Overdue invoice - {invoiceNumber}",
    emailBody: `<div style="font-family:Inter,system-ui,sans-serif;line-height:1.6;color:#0f172a;max-width:560px">
  <p>Dear {tenantName},</p>
  <p>Your payment of <strong>{amount}</strong> for unit {unit} at {property} was due on <strong>{dueDate}</strong> and is now overdue (invoice {invoiceNumber}).</p>
  <p>Please arrange payment as soon as possible.</p>
  <p style="color:#64748b;font-size:13px">— {company}</p>
</div>`,
  },
} as const;

/**
 * Send one automated Reminder for an unpaid Invoice to its Primary Tenant on
 * each enabled channel, once per dedupe key. Uses the invoice reminder path,
 * so each send is logged as an OutboundMessage and an InvoiceReminder row.
 * Returns the number of channels that went out.
 */
export async function dispatchInvoiceReminder(input: {
  companyId: string;
  invoiceId: string;
  kind: "due" | "overdue";
  dedupeKey: string;
  channels: AutomatedChannels;
}): Promise<number> {
  const invoice = await prisma.invoice.findFirst({
    where: { id: input.invoiceId, companyId: input.companyId, isDeleted: false },
    select: {
      tenant: {
        select: {
          id: true,
          contactEmail: true,
          contactPhone: true,
          user: { select: { phone: true } },
        },
      },
    },
  });
  if (!invoice) return 0;

  // Same contact resolution as sendInvoiceReminder (phone falls back to login).
  const recipient = {
    key: invoice.tenant.id,
    email: invoice.tenant.contactEmail?.trim() || null,
    phone:
      invoice.tenant.contactPhone?.trim() || invoice.tenant.user?.phone || null,
  };
  const plan = planAutomatedSends({
    recipients: [recipient],
    channels: input.channels,
    dedupeKey: () => input.dedupeKey,
    alreadySent: await loadAttemptedSends(input.companyId, [input.dedupeKey]),
  });
  if (!plan.length) return 0;

  const templates = TEMPLATES[input.kind];
  const { results } = await sendInvoiceReminder({
    companyId: input.companyId,
    invoiceId: input.invoiceId,
    channels: plan.map((p) => (p.channel === "EMAIL" ? "email" : "sms")),
    attachPdf: false,
    messages: {
      sms: templates.sms,
      emailSubject: templates.emailSubject,
      emailBody: templates.emailBody,
    },
    source: SmsMessageSource.AUTOMATION,
    notificationType:
      input.kind === "due"
        ? NotificationType.RENT_DUE_REMINDER
        : NotificationType.RENT_OVERDUE,
  });

  let sent = 0;
  for (const r of results) {
    if (r.channel === "whatsapp") continue;
    await recordAutomatedAttempt({
      companyId: input.companyId,
      channel: r.channel === "email" ? "EMAIL" : "SMS",
      dedupeKey: input.dedupeKey,
      success: r.success,
      error: r.error,
    });
    if (r.success) sent++;
  }
  return sent;
}
