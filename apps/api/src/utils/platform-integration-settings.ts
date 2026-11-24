import prisma from "@/lib/prisma";

/** Singleton platform integration row for global admin. */
export async function getOrCreatePlatformIntegrationSettings() {
  let row = await prisma.platformIntegrationSettings.findFirst();
  if (!row) {
    row = await prisma.platformIntegrationSettings.create({ data: {} });
  }
  return row;
}
