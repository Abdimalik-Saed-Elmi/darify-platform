import { InvoiceStatus } from '@prisma/client';
import { addDays } from 'date-fns';
import prisma from '@/lib/prisma';
import { resolveCompanyTimeZone } from '@/utils/business-timezone';
import { getOrCreateCompanySettings } from '@/utils/company-settings';
import { resolveAutomatedChannels } from '@/services/messaging/automated-message.service';
import {
  dueReminderOffset,
  invoiceDueReminderKey,
  isInvoiceOpen,
  isReminderHour,
  localDateKey,
  localHour,
} from '@/services/reminders/invoice-reminder-rules';
import { dispatchInvoiceReminder } from '@/services/reminders/invoice-reminder-dispatch';
import type { JobRunSummary } from '@/services/jobs/types';

/**
 * Rent-due Reminders: Messages to the Primary Tenant of each unpaid Invoice
 * whose due date is `rentReminderDays` away (company local date).
 */
export async function runRentDueRemindersJob(input?: {
  companyId?: string;
}): Promise<JobRunSummary> {
  const startedAt = new Date().toISOString();
  const errors: string[] = [];
  let companiesProcessed = 0;
  let itemsAffected = 0;
  const now = new Date();
  // Manual "Run now" (companyId set) skips the local sending-hours gate.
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
      const settings = await getOrCreateCompanySettings(c.id);
      if (!settings.automationEnabled) continue;
      const timeZone = resolveCompanyTimeZone(c.timezone); // Brief 15 A: the Company's zone; never 'UTC' by default (R10-R8(a))
      if (!forceRun && !isReminderHour(localHour(now, timeZone))) continue;

      const channels = await resolveAutomatedChannels(c.id);
      if (!channels.email && !channels.sms) continue;
      companiesProcessed++;

      const reminderDays = settings.rentReminderDays?.length
        ? settings.rentReminderDays
        : [7, 3, 1];
      const todayKey = localDateKey(now, timeZone);
      const todayUtc = new Date(`${todayKey}T00:00:00Z`);
      const maxDays = Math.max(0, ...reminderDays);

      const invoices = await prisma.invoice.findMany({
        where: {
          companyId: c.id,
          isDeleted: false,
          status: {
            in: [
              InvoiceStatus.PENDING,
              InvoiceStatus.PARTIALLY_PAID,
              InvoiceStatus.OVERDUE,
            ],
          },
          balance: { gt: 0 },
          dueDate: { gte: todayUtc, lt: addDays(todayUtc, maxDays + 1) },
        },
        select: { id: true, status: true, balance: true, dueDate: true },
      });

      for (const inv of invoices) {
        if (!isInvoiceOpen(inv)) continue;
        const daysBefore = dueReminderOffset({
          dueDate: inv.dueDate,
          todayKey,
          reminderDays,
        });
        if (daysBefore === null) continue;
        try {
          itemsAffected += await dispatchInvoiceReminder({
            companyId: c.id,
            invoiceId: inv.id,
            kind: 'due',
            dedupeKey: invoiceDueReminderKey(inv.id, daysBefore),
            channels,
          });
        } catch (e) {
          errors.push(
            `invoice ${inv.id}: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
      }
    } catch (e) {
      errors.push(
        `company ${c.id}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  return {
    jobName: 'rent-due-reminders',
    startedAt,
    finishedAt: new Date().toISOString(),
    companiesProcessed,
    itemsAffected,
    errors,
  };
}
