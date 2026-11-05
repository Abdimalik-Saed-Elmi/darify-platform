import { LeaseStatus } from '@prisma/client';
import { startOfDay } from 'date-fns';
import prisma from '@/lib/prisma';
import { getOrCreateCompanySettings } from '@/utils/company-settings';
import type { JobRunSummary } from '@/services/jobs/types';
import { expireLease } from '@/services/lease.service';
import { resyncRetiredUnitStatuses } from '@/services/unit-occupancy.service';

export async function runLeaseAutoExpireJob(input?: {
  companyId?: string;
}): Promise<JobRunSummary> {
  const startedAt = new Date().toISOString();
  const errors: string[] = [];
  let companiesProcessed = 0;
  let itemsAffected = 0;
  const todayStart = startOfDay(new Date());

  const companies = await prisma.company.findMany({
    where: {
      isDeleted: false,
      isActive: true,
      ...(input?.companyId ? { id: input.companyId } : {}),
    },
    select: { id: true },
  });

  for (const c of companies) {
    try {
      const settings = await getOrCreateCompanySettings(c.id);
      if (!settings.automationEnabled) continue;
      companiesProcessed++;

      // Heal legacy Units still marked with the retired MAINTENANCE status.
      await resyncRetiredUnitStatuses(c.id);

      const leases = await prisma.lease.findMany({
        where: {
          companyId: c.id,
          isDeleted: false,
          status: LeaseStatus.ACTIVE,
          endDate: { not: null, lt: todayStart },
        },
        select: { id: true },
      });

      for (const lease of leases) {
        // Expire through the lease service so the Unit is left vacant.
        await expireLease(lease.id);
        itemsAffected++;
      }
    } catch (e) {
      errors.push(
        `company ${c.id}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  return {
    jobName: 'lease-auto-expire',
    startedAt,
    finishedAt: new Date().toISOString(),
    companiesProcessed,
    itemsAffected,
    errors,
  };
}
