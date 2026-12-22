import prisma from "@/lib/prisma";
import { uniqueViolationTarget } from "@/lib/unique-violation";

const DEFAULTS = {
  maintenanceAlertsEnabled: true,
  automationEnabled: true,
  rentReminderDays: [7, 3, 1],
  leaseExpiryReminderDays: [60, 30, 7],
  maintenanceIdleHours: 48,
  emailChannelEnabled: false,
  smsChannelEnabled: false,
};

/**
 * Ensures a CompanySettings row exists with PM defaults. Two requests may both find none and both make it: the unique
 * key on companyId lets one through, and the other reads the row the first made.
 */
export async function getOrCreateCompanySettings(companyId: string) {
  const settings = await prisma.companySettings.findUnique({
    where: { companyId },
  });
  if (settings) return settings;

  try {
    return await prisma.companySettings.create({ data: { companyId, ...DEFAULTS } });
  } catch (err) {
    if (!uniqueViolationTarget(err)) throw err;
    const made = await prisma.companySettings.findUnique({ where: { companyId } });
    if (!made) throw err;
    return made;
  }
}
