import { InvoiceStatus } from '@prisma/client';
import prisma from '@/lib/prisma';
import { resolveCompanyTimeZone } from '@/utils/business-timezone';
import { getOrCreateCompanySettings } from '@/utils/company-settings';
import { resolveAutomatedChannels } from '@/services/messaging/automated-message.service';
import {
  invoiceOverdueReminderKey,
  isInvoiceOpen,
  isReminderHour,
  localDateKey,
  localHour,
  overdueReminderDay,
  shouldMarkOverdue,
} from '@/services/reminders/invoice-reminder-rules';
import { dispatchInvoiceReminder } from '@/services/reminders/invoice-reminder-dispatch';
import type { JobRunSummary } from '@/services/jobs/types';

/**
 * Overdue rent: marks unpaid PENDING Invoices past their due date as OVERDUE
 * (always, regardless of automation settings), then sends overdue Reminders
 * to the Primary Tenant the day after the due date and weekly after that.
 */
export async function runRentOverdueJob(input?: {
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

      const pastDue = await prisma.invoice.findMany({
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
          dueDate: { lt: todayUtc },
        },
        select: { id: true, status: true, balance: true, dueDate: true },
      });

      const toMark = pastDue
        .filter((inv) => shouldMarkOverdue(inv, todayKey))
        .map((inv) => inv.id);
      if (toMark.length) {
        await prisma.invoice.updateMany({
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
        if (overdueReminderDay({ dueDate: inv.dueDate, todayKey }) === null) {
          continue;
        }
        try {
          itemsAffected += await dispatchInvoiceReminder({
            companyId: c.id,
            invoiceId: inv.id,
            kind: 'overdue',
            dedupeKey: invoiceOverdueReminderKey(inv.id, todayKey),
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
    jobName: 'rent-overdue',
    startedAt,
    finishedAt: new Date().toISOString(),
    companiesProcessed,
    itemsAffected,
    errors,
  };
}
