import prisma from '@/lib/prisma';
import { getOrCreateCompanySettings } from '@/utils/company-settings';
import {
  autoGenerateInvoicesForCompany,
  getZonedParts,
  isSameLocalMonth,
} from '@/services/financial/auto-invoice.service';
import type { JobRunSummary } from '@/services/jobs/types';
import { isKnownTimeZone, resolveCompanyTimeZone } from '@/utils/business-timezone';

export async function runAutoGenerateInvoicesJob(input?: {
  companyId?: string;
}): Promise<JobRunSummary> {
  const startedAt = new Date().toISOString();
  const errors: string[] = [];
  let companiesProcessed = 0;
  let itemsAffected = 0;
  const now = new Date();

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
      if (!settings.automationEnabled || !settings.autoInvoiceEnabled) {
        continue;
      }

      // The same zone the service bills in (Brief 14 G8), so the hour gate and the month agree. A
      // Company whose zone is not an IANA name is billed on Africa/Mogadishu's calendar (R10-G2
      // default) and the fallback is recorded in this run's errors, not only logged (ledger review F3).
      // A missing zone reads as Mogadishu silently until R10-G2 is answered.
      const timeZone = resolveCompanyTimeZone(c.timezone);
      if (c.timezone?.trim() && !isKnownTimeZone(c.timezone)) {
        errors.push(
          `company ${c.id}: timezone ${JSON.stringify(c.timezone)} is not on the time zone list; billed on ${timeZone} (R10-R8 guard). Contact support to correct it.`,
        );
      }
      const local = getZonedParts(now, timeZone);
      const dayOfMonth = Math.min(28, Math.max(1, settings.autoInvoiceDayOfMonth ?? 1));
      const hour = Math.min(23, Math.max(0, settings.autoInvoiceHour ?? 2));

      // Manual "Run now" (companyId set) skips day/hour and month gates;
      // invoice dedupe still prevents duplicates.
      const forceRun = Boolean(input?.companyId);
      if (!forceRun) {
        if (local.day !== dayOfMonth || local.hour !== hour) {
          continue;
        }
        if (
          settings.autoInvoiceLastRunAt &&
          isSameLocalMonth(settings.autoInvoiceLastRunAt, now, timeZone)
        ) {
          continue;
        }
      }

      companiesProcessed++;
      const result = await autoGenerateInvoicesForCompany(c.id);
      itemsAffected += result.createdCount;

      await prisma.companySettings.update({
        where: { companyId: c.id },
        data: { autoInvoiceLastRunAt: now },
      });
    } catch (e) {
      errors.push(
        `company ${c.id}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  return {
    jobName: 'auto-generate-invoices',
    startedAt,
    finishedAt: new Date().toISOString(),
    companiesProcessed,
    itemsAffected,
    errors,
  };
}
