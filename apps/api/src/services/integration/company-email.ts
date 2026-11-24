import { getOrCreateCompanySettings } from "@/utils/company-settings";
import { getUtilityIntegrationSettings } from "@/utils/utility-integration-settings";
import {
  getParentCompanyEmailSettings,
  getUtilityIntegrationContext,
} from "@/services/utility/utility-integration-resolver";
import { getOrCreatePlatformIntegrationSettings } from "@/utils/platform-integration-settings";
import {
  decryptIntegrationSecret,
  isIntegrationCryptoConfigured,
} from "@/utils/integration-credentials-crypto";
import {
  buildResendConfig,
  type ResendConfig,
} from "@/services/integration/resend.service";

export function isCompanyEmailConfigured(settings: {
  resendApiKeyEncrypted?: string | null;
  emailAddress?: string | null;
}): boolean {
  return Boolean(
    isIntegrationCryptoConfigured() &&
      settings.resendApiKeyEncrypted?.trim() &&
      settings.emailAddress?.trim(),
  );
}

export function isUtilityEmailConfigured(settings: {
  resendApiKeyEncrypted?: string | null;
  emailAddress?: string | null;
}): boolean {
  return isCompanyEmailConfigured(settings);
}

export function isPlatformEmailConfigured(settings: {
  resendApiKeyEncrypted?: string | null;
  fromEmail?: string | null;
}): boolean {
  return Boolean(
    isIntegrationCryptoConfigured() &&
      settings.resendApiKeyEncrypted?.trim() &&
      settings.fromEmail?.trim(),
  );
}

export async function resolveCompanyResendConfig(
  companyId: string,
): Promise<ResendConfig | null> {
  if (!isIntegrationCryptoConfigured()) return null;
  const settings = await getOrCreateCompanySettings(companyId);
  if (!isCompanyEmailConfigured(settings)) return null;
  return buildResendConfig({
    apiKey: decryptIntegrationSecret(settings.resendApiKeyEncrypted!),
    fromEmail: settings.emailAddress!,
    fromName: settings.fromName,
  });
}

export async function resolveUtilityResendConfig(
  utilityCompanyId: string,
): Promise<ResendConfig | null> {
  if (!isIntegrationCryptoConfigured()) return null;

  const utilityRow = await getUtilityIntegrationSettings(utilityCompanyId);
  if (utilityRow && isUtilityEmailConfigured(utilityRow)) {
    return buildResendConfig({
      apiKey: decryptIntegrationSecret(utilityRow.resendApiKeyEncrypted!),
      fromEmail: utilityRow.emailAddress!,
      fromName: utilityRow.fromName,
    });
  }

  const ctx = await getUtilityIntegrationContext(utilityCompanyId);
  if (!ctx) return null;

  if (!ctx.isOwnCompanyUtility) return null;

  const companySettings = await getParentCompanyEmailSettings(ctx.parentCompanyId);
  if (!isCompanyEmailConfigured(companySettings)) return null;

  return buildResendConfig({
    apiKey: decryptIntegrationSecret(companySettings.resendApiKeyEncrypted!),
    fromEmail: companySettings.emailAddress!,
    fromName: companySettings.fromName,
  });
}

/** Platform Resend config used by global admin (company onboarding emails, etc.). */
export async function resolvePlatformResendConfig(): Promise<ResendConfig | null> {
  if (!isIntegrationCryptoConfigured()) return null;
  const settings = await getOrCreatePlatformIntegrationSettings();
  if (!isPlatformEmailConfigured(settings)) return null;
  return buildResendConfig({
    apiKey: decryptIntegrationSecret(settings.resendApiKeyEncrypted!),
    fromEmail: settings.fromEmail!,
    fromName: settings.fromName,
  });
}
