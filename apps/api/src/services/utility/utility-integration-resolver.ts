import prisma from "@/lib/prisma";
import { getOrCreateCompanySettings } from "@/utils/company-settings";
import type { WhatsAppWebScope } from "@/services/integration/whatsapp-web.service";

export type UtilityIntegrationContext = {
  utilityCompanyId: string;
  parentCompanyId: string;
  parentCompanyName: string;
  isOwnCompanyUtility: boolean;
};

export type UtilityIntegrationMeta = {
  useCompanyDefaults: boolean;
  isOwnCompanyUtility: boolean;
  isPersisted: boolean;
  parentCompanyId: string;
  parentCompanyName: string;
  inheritedFrom: string | null;
};

export function utilityIntegrationMeta(
  ctx: UtilityIntegrationContext,
  isPersisted: boolean,
): UtilityIntegrationMeta {
  const isInternal = ctx.isOwnCompanyUtility;
  return {
    useCompanyDefaults: isInternal ? !isPersisted : false,
    isOwnCompanyUtility: isInternal,
    isPersisted,
    parentCompanyId: ctx.parentCompanyId,
    parentCompanyName: ctx.parentCompanyName,
    inheritedFrom: !isInternal || isPersisted ? null : ctx.parentCompanyName,
  };
}

export async function getUtilityIntegrationContext(
  utilityCompanyId: string,
): Promise<UtilityIntegrationContext | null> {
  const row = await prisma.utilityCompany.findFirst({
    where: { id: utilityCompanyId, isDeleted: false },
    select: {
      id: true,
      parentCompanyId: true,
      isOwnCompanyUtility: true,
      parentCompany: { select: { name: true } },
    },
  });
  if (!row) return null;
  return {
    utilityCompanyId: row.id,
    parentCompanyId: row.parentCompanyId,
    parentCompanyName: row.parentCompany.name,
    isOwnCompanyUtility: row.isOwnCompanyUtility,
  };
}

export async function hasUtilityEmailOverride(
  utilityCompanyId: string,
): Promise<boolean> {
  const row = await prisma.utilityCompanyIntegrationSettings.findUnique({
    where: { utilityCompanyId },
    select: { id: true },
  });
  return Boolean(row);
}

export async function hasUtilitySmsOverride(
  utilityCompanyId: string,
): Promise<boolean> {
  const row = await prisma.utilityCompanySmsSettings.findUnique({
    where: { utilityCompanyId },
    select: { id: true },
  });
  return Boolean(row);
}

export async function hasUtilityWhatsAppOverride(
  utilityCompanyId: string,
): Promise<boolean> {
  const row = await prisma.utilityCompanyWhatsAppSettings.findUnique({
    where: { utilityCompanyId },
    select: { id: true },
  });
  return Boolean(row);
}

export async function clearUtilityEmailOverride(
  utilityCompanyId: string,
): Promise<void> {
  await prisma.utilityCompanyIntegrationSettings.deleteMany({
    where: { utilityCompanyId },
  });
}

export async function clearUtilitySmsOverride(
  utilityCompanyId: string,
): Promise<void> {
  await prisma.utilityCompanySmsSettings.deleteMany({
    where: { utilityCompanyId },
  });
}

export async function clearUtilityWhatsAppOverride(
  utilityCompanyId: string,
): Promise<void> {
  await prisma.utilityCompanyWhatsAppSettings.deleteMany({
    where: { utilityCompanyId },
  });
}

/** Parent company email settings used when utility has no override row. */
export async function getParentCompanyEmailSettings(parentCompanyId: string) {
  return getOrCreateCompanySettings(parentCompanyId);
}

/** Resolve WhatsApp session scope: utility row → utility session, else parent company. */
export async function resolveWhatsAppScopeForUtility(
  utilityCompanyId: string,
  parentCompanyId: string,
  isOwnCompanyUtility = false,
): Promise<WhatsAppWebScope> {
  if (!isOwnCompanyUtility) {
    return { type: "utility", utilityCompanyId };
  }
  const hasOverride = await hasUtilityWhatsAppOverride(utilityCompanyId);
  if (hasOverride) {
    return { type: "utility", utilityCompanyId };
  }
  return { type: "company", companyId: parentCompanyId };
}
