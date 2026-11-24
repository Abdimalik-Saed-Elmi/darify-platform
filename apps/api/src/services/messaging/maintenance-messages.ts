import type { MaintenanceRequest } from '@prisma/client';
import { NotificationType } from '@prisma/client';
import { RELATED_ENTITY_MAINTENANCE_REQUEST } from '@/constants/notification-entities';
import { getOrCreateCompanySettings } from '@/utils/company-settings';
import logger from '@/utils/logger';
import {
  resolveBuildingStaffUserIds,
  resolveUserRecipients,
  sendAutomatedMessage,
} from '@/services/messaging/automated-message.service';

/**
 * Maintenance alert Messages to staff and reporters. Gated by
 * `CompanySettings.maintenanceAlertsEnabled` plus the Automation channel
 * toggles. Best-effort: never throws.
 */

async function alertsEnabled(companyId: string): Promise<boolean> {
  const settings = await getOrCreateCompanySettings(companyId);
  return settings.maintenanceAlertsEnabled;
}

function without(ids: Array<string | null | undefined>, exclude?: string | null) {
  return [...new Set(ids.filter((id): id is string => Boolean(id) && id !== exclude))];
}

/** New request → company admins and the building's managers (not the reporter). */
export async function sendMaintenanceCreatedMessages(
  row: MaintenanceRequest,
  actorUserId?: string | null,
) {
  try {
    if (!(await alertsEnabled(row.companyId))) return;
    const staff = await resolveBuildingStaffUserIds(row.companyId, row.buildingId);
    const recipients = await resolveUserRecipients(
      row.companyId,
      without(without(staff, row.reportedById), actorUserId),
    );
    await sendAutomatedMessage({
      companyId: row.companyId,
      recipients,
      subject: 'New maintenance request',
      body: `New maintenance request: ${row.title} — reported and awaiting action.`,
      relatedType: RELATED_ENTITY_MAINTENANCE_REQUEST,
      relatedId: row.id,
      dedupeKey: (k) => `maint_created:${row.id}:u:${k}`,
      notificationType: NotificationType.MAINTENANCE_CREATED,
    });
  } catch (e) {
    logger.error('sendMaintenanceCreatedMessages', e);
  }
}

/**
 * Assignment → the new assignee. Status change → the reporter and assignee.
 * The staff member who made the change is never messaged about it.
 */
export async function sendMaintenanceUpdatedMessages(
  before: MaintenanceRequest,
  after: MaintenanceRequest,
  actorUserId?: string | null,
) {
  try {
    if (!(await alertsEnabled(after.companyId))) return;

    if (after.assignedToId && after.assignedToId !== before.assignedToId) {
      const recipients = await resolveUserRecipients(
        after.companyId,
        without([after.assignedToId], actorUserId),
      );
      await sendAutomatedMessage({
        companyId: after.companyId,
        recipients,
        subject: 'Maintenance request assigned to you',
        body: `You were assigned a maintenance request: ${after.title}`,
        relatedType: RELATED_ENTITY_MAINTENANCE_REQUEST,
        relatedId: after.id,
        dedupeKey: (k) => `maint_assigned:${after.id}:${after.assignedToId}:u:${k}`,
        notificationType: NotificationType.MAINTENANCE_ASSIGNED,
      });
    }

    if (after.status !== before.status) {
      const recipients = await resolveUserRecipients(
        after.companyId,
        without([after.reportedById, after.assignedToId], actorUserId),
      );
      await sendAutomatedMessage({
        companyId: after.companyId,
        recipients,
        subject: 'Maintenance status updated',
        body: `Maintenance request "${after.title}" is now ${after.status.replace(/_/g, ' ').toLowerCase()}.`,
        relatedType: RELATED_ENTITY_MAINTENANCE_REQUEST,
        relatedId: after.id,
        dedupeKey: (k) =>
          `maint_status:${after.id}:${before.status}>${after.status}:u:${k}`,
        notificationType: NotificationType.MAINTENANCE_STATUS_CHANGED,
      });
    }
  } catch (e) {
    logger.error('sendMaintenanceUpdatedMessages', e);
  }
}
