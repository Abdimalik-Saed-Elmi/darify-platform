import prisma from "@/lib/prisma";

/** Ensures a CompanySettings row exists with PM defaults. */
export async function getOrCreateCompanySettings(companyId: string) {
  let settings = await prisma.companySettings.findUnique({
    where: { companyId },
  });

  if (!settings) {
    settings = await prisma.companySettings.create({
      data: {
        companyId,
        maintenanceAlertsEnabled: true,
        automationEnabled: true,
        rentReminderDays: [7, 3, 1],
        leaseExpiryReminderDays: [60, 30, 7],
        maintenanceIdleHours: 48,
        emailChannelEnabled: false,
        smsChannelEnabled: false,
      },
    });
  }

  return settings;
}
