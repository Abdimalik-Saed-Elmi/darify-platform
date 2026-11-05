import { MaintenanceStatus, NotificationType } from '@prisma/client';
import { RELATED_ENTITY_MAINTENANCE_REQUEST } from '@/constants/notification-entities';
import { subHours } from 'date-fns';
import prisma from '@/lib/prisma';
import { getOrCreateCompanySettings } from '@/utils/company-settings';
import {
  resolveBuildingStaffUserIds,
  resolveUserRecipients,
  sendAutomatedMessage,
} from '@/services/messaging/automated-message.service';
import type { JobRunSummary } from '@/services/jobs/types';

/**
 * Idle maintenance alert: a Message to company admins and the building's
 * managers once per day while a request has had no update for
 * `maintenanceIdleHours`.
 */
export async function runMaintenanceIdleJob(input?: {
  companyId?: string;
}): Promise<JobRunSummary> {
  const startedAt = new Date().toISOString();
  const errors: string[] = [];
  let companiesProcessed = 0;
  let itemsAffected = 0;
  const dayKey = new Date().toISOString().slice(0, 10);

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
      if (!settings.automationEnabled || !settings.maintenanceAlertsEnabled) {
        continue;
      }
      companiesProcessed++;

      const hours = settings.maintenanceIdleHours ?? 48;
      const cutoff = subHours(new Date(), hours);

      const rows = await prisma.maintenanceRequest.findMany({
        where: {
          companyId: c.id,
          isDeleted: false,
          status: { in: [MaintenanceStatus.OPEN, MaintenanceStatus.IN_PROGRESS] },
          updatedAt: { lt: cutoff },
        },
        select: { id: true, buildingId: true, title: true },
      });

      for (const m of rows) {
        const recipients = await resolveUserRecipients(
          c.id,
          await resolveBuildingStaffUserIds(c.id, m.buildingId),
        );
        if (!recipients.length) continue;

        const r = await sendAutomatedMessage({
          companyId: c.id,
          recipients,
          subject: 'Maintenance request needs attention',
          body: `Maintenance request "${m.title}" has had no updates for over ${hours} hours.`,
          relatedType: RELATED_ENTITY_MAINTENANCE_REQUEST,
          relatedId: m.id,
          dedupeKey: (k) => `maint_idle:${m.id}:day:${dayKey}:u:${k}`,
          notificationType: NotificationType.MAINTENANCE_IDLE,
        });
        itemsAffected += r.sent;
      }
    } catch (e) {
      errors.push(
        `company ${c.id}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  return {
    jobName: 'maintenance-idle',
    startedAt,
    finishedAt: new Date().toISOString(),
    companiesProcessed,
    itemsAffected,
    errors,
  };
}
