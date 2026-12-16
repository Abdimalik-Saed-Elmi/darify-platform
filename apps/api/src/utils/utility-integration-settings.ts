import prisma from "@/lib/prisma";
import { withAddedCompanyIdFrom } from "@/lib/added-company-id";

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
      // ADR-054: on PostgreSQL the row names its Company, the Utility Company's parent.
      data: await withAddedCompanyIdFrom(
        {
          utilityCompanyId,
          smtpPort: 587,
          smtpUseTls: true,
        },
        () =>
          prisma.utilityCompany
            .findUniqueOrThrow({ where: { id: utilityCompanyId }, select: { parentCompanyId: true } })
            .then((u) => u.parentCompanyId),
      ),
    });
  }

  return settings;
}

/** @deprecated Prefer getUtilityIntegrationSettings + ensureUtilityIntegrationSettings */
export async function getOrCreateUtilityIntegrationSettings(utilityCompanyId: string) {
  return ensureUtilityIntegrationSettings(utilityCompanyId);
}
