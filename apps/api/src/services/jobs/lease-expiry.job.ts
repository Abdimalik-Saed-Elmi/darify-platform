import { LeaseStatus, NotificationType } from '@prisma/client';
import { RELATED_ENTITY_LEASE } from '@/constants/notification-entities';
import { addDays, endOfDay, startOfDay } from 'date-fns';
import prisma from '@/lib/prisma';
import { unitPlaceNamer } from '@/utils/unit-place';
import { getOrCreateCompanySettings } from '@/utils/company-settings';
import {
  resolveCompanyAdminUserIds,
  resolveLeasePrimaryTenantRecipient,
  resolveUserRecipients,
  sendAutomatedMessage,
} from '@/services/messaging/automated-message.service';
import type { JobRunSummary } from '@/services/jobs/types';

const leaseExpiringKey = (leaseId: string, daysBefore: number, recipientKey: string) =>
  `lease_expiring:${leaseId}:d${daysBefore}:u:${recipientKey}`;

/**
 * Lease-expiry Reminders: Messages to the Primary Tenant and company admins
 * `leaseExpiryReminderDays` before an active Lease ends.
 */
export async function runLeaseExpiryRemindersJob(input?: {
  companyId?: string;
}): Promise<JobRunSummary> {
  const startedAt = new Date().toISOString();
  const errors: string[] = [];
  let companiesProcessed = 0;
  let itemsAffected = 0;
  const today = startOfDay(new Date());

  const companies = await prisma.company.findMany({
    where: {
      isDeleted: false,
      isActive: true,
      ...(input?.companyId ? { id: input.companyId } : {}),
    },
    select: { id: true, name: true },
  });

  for (const c of companies) {
    try {
      const settings = await getOrCreateCompanySettings(c.id);
      if (!settings.automationEnabled) continue;
      companiesProcessed++;

      const daysList = settings.leaseExpiryReminderDays?.length
        ? settings.leaseExpiryReminderDays
        : [60, 30, 7];
      const admins = await resolveUserRecipients(
        c.id,
        await resolveCompanyAdminUserIds(c.id),
      );

      for (const daysBefore of daysList) {
        const target = addDays(today, daysBefore);
        const from = startOfDay(target);
        const to = endOfDay(target);

        const leases = await prisma.lease.findMany({
          where: {
            companyId: c.id,
            isDeleted: false,
            status: LeaseStatus.ACTIVE,
            endDate: { not: null, gte: from, lte: to },
          },
          select: {
            id: true,
            endDate: true,
            contractNumber: true,
            unit: {
              select: { unitNumber: true, propertyId: true, building: { select: { name: true } } },
            },
          },
        });
        const place = await unitPlaceNamer(prisma, leases.map((l) => l.unit));

        for (const lease of leases) {
          if (!lease.endDate) continue;
          const endDate = lease.endDate.toISOString().slice(0, 10);
          const unitLabel = lease.unit
            ? `${lease.unit.unitNumber} at ${place(lease.unit)}`
            : 'your unit';

          const tenant = await resolveLeasePrimaryTenantRecipient(lease.id);
          if (tenant) {
            const r = await sendAutomatedMessage({
              companyId: c.id,
              recipients: [tenant],
              subject: 'Your lease is ending soon',
              body: `Your lease for ${unitLabel} ends on ${endDate}. Please contact us about renewal. - ${c.name}`,
              relatedType: RELATED_ENTITY_LEASE,
              relatedId: lease.id,
              dedupeKey: (k) => leaseExpiringKey(lease.id, daysBefore, k),
              notificationType: NotificationType.LEASE_EXPIRING,
            });
            itemsAffected += r.sent;
          }

          const label = lease.contractNumber ?? lease.id.slice(-6);
          const r = await sendAutomatedMessage({
            companyId: c.id,
            recipients: admins,
            subject: 'Lease expiring soon',
            body: `Lease ${label} for ${unitLabel} ends on ${endDate} (${daysBefore} days).`,
            relatedType: RELATED_ENTITY_LEASE,
            relatedId: lease.id,
            dedupeKey: (k) => leaseExpiringKey(lease.id, daysBefore, k),
            notificationType: NotificationType.LEASE_EXPIRING,
          });
          itemsAffected += r.sent;
        }
      }
    } catch (e) {
      errors.push(
        `company ${c.id}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  return {
    jobName: 'lease-expiry-reminders',
    startedAt,
    finishedAt: new Date().toISOString(),
    companiesProcessed,
    itemsAffected,
    errors,
  };
}
