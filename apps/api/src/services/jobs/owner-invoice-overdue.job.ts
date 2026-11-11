import { InvoiceStatus, NotificationType, SmsMessageSource } from '@prisma/client';
import prisma from '@/lib/prisma';
import { resolveCompanyTimeZone } from '@/utils/business-timezone';
import { getOrCreateCompanySettings } from '@/utils/company-settings';
import {
  loadAttemptedSends,
  recordAutomatedAttempt,
  resolveAutomatedChannels,
} from '@/services/messaging/automated-message.service';
import { planAutomatedSends } from '@/services/messaging/automated-message-plan';
import {
  isInvoiceOpen,
  isReminderHour,
  localDateKey,
  localHour,
  overdueReminderDay,
  shouldMarkOverdue,
} from '@/services/reminders/invoice-reminder-rules';
import {
  OWNER_INVOICE_OVERDUE_TEMPLATES,
  sendOwnerMessage,
} from '@/services/owner-invoice/owner-invoice-messaging.service';
import type { JobRunSummary } from '@/services/jobs/types';

export function ownerInvoiceOverdueReminderKey(invoiceId: string, todayKey: string) {
  return `owner_invoice_overdue:${invoiceId}:day:${todayKey}`;
}

/**
 * Overdue Owner Invoices, same rules as tenant rent (rent-overdue job): mark
 * unpaid PENDING Owner Invoices past their due date OVERDUE, then remind the
 * Owner the day after the due date and weekly after that (email / SMS per the
 * Company's Automation settings, deduped per day).
 */
export async function runOwnerInvoiceOverdueJob(input?: {
  companyId?: string;
}): Promise<JobRunSummary> {
  const startedAt = new Date().toISOString();
  const errors: string[] = [];
  let companiesProcessed = 0;
  let itemsAffected = 0;
  const now = new Date();
  const forceRun = Boolean(input?.companyId);

  const companies = await prisma.company.findMany({
    where: {
      isDeleted: false,
      isActive: true,
      ...(input?.companyId ? { id: input.companyId } : {}),
    },
    select: { id: true, timezone: true },
  });

  for (const c of companies) {
    try {
      companiesProcessed++;
      const timeZone = resolveCompanyTimeZone(c.timezone); // Brief 15 A: the Company's zone; never 'UTC' by default (R10-R8(a))
      const todayKey = localDateKey(now, timeZone);
      const todayUtc = new Date(`${todayKey}T00:00:00Z`);

      const pastDue = await prisma.ownerInvoice.findMany({
        where: {
          companyId: c.id,
          status: {
            in: [InvoiceStatus.PENDING, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE],
          },
          balance: { gt: 0 },
          dueDate: { lt: todayUtc },
        },
        select: {
          id: true,
          status: true,
          balance: true,
          dueDate: true,
          owner: { select: { id: true, email: true, phone: true } },
        },
      });

      const toMark = pastDue.filter((inv) => shouldMarkOverdue(inv, todayKey)).map((inv) => inv.id);
      if (toMark.length) {
        await prisma.ownerInvoice.updateMany({
          where: { id: { in: toMark }, status: InvoiceStatus.PENDING },
          data: { status: InvoiceStatus.OVERDUE },
        });
        itemsAffected += toMark.length;
      }

      const settings = await getOrCreateCompanySettings(c.id);
      if (!settings.automationEnabled) continue;
      if (!forceRun && !isReminderHour(localHour(now, timeZone))) continue;
      const channels = await resolveAutomatedChannels(c.id);
      if (!channels.email && !channels.sms) continue;

      for (const inv of pastDue) {
        if (!isInvoiceOpen(inv)) continue;
        if (overdueReminderDay({ dueDate: inv.dueDate, todayKey }) === null) continue;
        const dedupeKey = ownerInvoiceOverdueReminderKey(inv.id, todayKey);
        try {
          const plan = planAutomatedSends({
            recipients: [
              { key: inv.owner.id, email: inv.owner.email, phone: inv.owner.phone },
            ],
            channels,
            dedupeKey: () => dedupeKey,
            alreadySent: await loadAttemptedSends(c.id, [dedupeKey]),
          });
          if (!plan.length) continue;
          const { results } = await sendOwnerMessage({
            companyId: c.id,
            kind: 'invoice',
            id: inv.id,
            channels: plan.map((p) => (p.channel === 'EMAIL' ? 'email' : 'sms')),
            attachPdf: false,
            messages: OWNER_INVOICE_OVERDUE_TEMPLATES,
            source: SmsMessageSource.AUTOMATION,
            notificationType: NotificationType.RENT_OVERDUE,
          });
          for (const r of results) {
            if (r.channel === 'whatsapp') continue;
            await recordAutomatedAttempt({
              companyId: c.id,
              channel: r.channel === 'email' ? 'EMAIL' : 'SMS',
              dedupeKey,
              success: r.success,
              error: r.error,
            });
            if (r.success) itemsAffected++;
          }
        } catch (e) {
          errors.push(`owner invoice ${inv.id}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    } catch (e) {
      errors.push(`company ${c.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return {
    jobName: 'owner-invoice-overdue',
    startedAt,
    finishedAt: new Date().toISOString(),
    companiesProcessed,
    itemsAffected,
    errors,
  };
}
