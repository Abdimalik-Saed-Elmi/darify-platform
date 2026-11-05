import prisma from "@/lib/prisma";

/** Returns utility email integration row if the utility admin saved a custom override. */
export async function getUtilityIntegrationSettings(utilityCompanyId: string) {
  return prisma.utilityCompanyIntegrationSettings.findUnique({
    where: { utilityCompanyId },
  });
}

/** Creates a utility email override row on first custom save (not on GET). */
export async function ensureUtilityIntegrationSettings(utilityCompanyId: string) {
  let settings = await getUtilityIntegrationSettings(utilityCompanyId);

  if (!settings) {
    settings = await prisma.utilityCompanyIntegrationSettings.create({
      data: {
        utilityCompanyId,
        smtpPort: 587,
        smtpUseTls: true,
      },
    });
  }

  return settings;
}

/** @deprecated Prefer getUtilityIntegrationSettings + ensureUtilityIntegrationSettings */
export async function getOrCreateUtilityIntegrationSettings(utilityCompanyId: string) {
  return ensureUtilityIntegrationSettings(utilityCompanyId);
}
