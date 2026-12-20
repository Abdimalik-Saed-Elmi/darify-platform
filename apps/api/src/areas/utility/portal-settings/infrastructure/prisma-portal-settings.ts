import { Injectable } from "@nestjs/common";
import { withAddedCompanyIdFrom } from "@/lib/added-company-id";
import prisma from "@/lib/prisma";
import {
  beginWhatsAppWebConnection,
  buildWhatsAppHooks,
  companyRowToPayload,
  disconnectWhatsAppScope,
  mergeWhatsAppWebState,
  resolveWhatsAppConnectAfterError,
  utilityRowToPayload,
  utilityScope,
} from "@/services/integration/whatsapp-settings.helper";
import { sendWhatsAppWebMessage, sessionKeyFromScope } from "@/services/integration/whatsapp-web.service";
import { findUtilityContext, listAssignedUtilityCompanies, parentCompanyIdOf, setActiveUtilityCompany } from "@/services/utility/utility-context.service";
import {
  clearUtilityEmailOverride,
  clearUtilitySmsOverride,
  clearUtilityWhatsAppOverride,
  getParentCompanyEmailSettings,
  getUtilityIntegrationContext,
  hasUtilityWhatsAppOverride,
  resolveWhatsAppScopeForUtility,
} from "@/services/utility/utility-integration-resolver";
import { getOrCreateUtilityPdfSettings, getUtilityPdfSettingsFormPayload, resolveEffectiveUtilityPdfContext } from "@/utils/pdf-settings";
import { ensureUtilityIntegrationSettings, getUtilityIntegrationSettings } from "@/utils/utility-integration-settings";
import type {
  PortalContext,
  PortalDocumentSettings,
  PortalDocumentsPort,
  PortalEmailPort,
  PortalEmailRow,
  PortalEmailUpdate,
  PortalProvider,
  PortalProvidersPort,
  PortalSmsPort,
  PortalSmsRow,
  PortalWhatsAppLink,
  PortalWhatsAppPort,
  PortalWhatsAppView,
  ProviderOf,
  ProviderSettings,
} from "../application/portal-settings";
import type { ProviderIntegration, ProviderSettingsUpdate } from "../domain/portal-settings";

/*
 * THE UTILITY PORTAL SETTINGS' DATABASE AND WHATSAPP SESSION (issue #233): the calls of UtilityPortalController.ts and of the
 * four controllers under controller/utility/setting, unchanged.
 */

const SETTINGS_SELECT = {
  id: true,
  name: true,
  type: true,
  ratePerUnit: true,
  fixedAmount: true,
  unitLabel: true,
  paymentInstructions: true,
  isOwnCompanyUtility: true,
} as const;

@Injectable()
export class PrismaPortalProviders implements PortalProvidersPort {
  async context(userId: string, requestedId: string): Promise<{ ok: true; ctx: PortalContext } | { ok: false; error: string }> {
    return findUtilityContext(userId, requestedId);
  }
  async assigned(userId: string): Promise<Record<string, unknown>[]> {
    return listAssignedUtilityCompanies(userId);
  }
  async setActive(userId: string, utilityCompanyId: string): Promise<boolean> {
    return setActiveUtilityCompany(userId, utilityCompanyId);
  }
  async settings(utilityCompanyIds: string[]): Promise<ProviderSettings[]> {
    return prisma.utilityCompany.findMany({
      where: { id: { in: utilityCompanyIds }, isDeleted: false, isActive: true },
      select: SETTINGS_SELECT,
      orderBy: [{ type: "asc" }, { name: "asc" }],
    });
  }
  async findActive(utilityCompanyId: string): Promise<PortalProvider | null> {
    return prisma.utilityCompany.findFirst({ where: { id: utilityCompanyId, isDeleted: false, isActive: true }, select: { id: true, type: true } });
  }
  async update(utilityCompanyId: string, data: ProviderSettingsUpdate): Promise<ProviderSettings> {
    return prisma.utilityCompany.update({ where: { id: utilityCompanyId }, data, select: SETTINGS_SELECT });
  }
  async integration(utilityCompanyId: string): Promise<ProviderIntegration | null> {
    return getUtilityIntegrationContext(utilityCompanyId);
  }
}

@Injectable()
export class PrismaPortalEmail implements PortalEmailPort {
  async find(utilityCompanyId: string): Promise<PortalEmailRow | null> {
    return getUtilityIntegrationSettings(utilityCompanyId);
  }
  async ofCompany(companyId: string): Promise<PortalEmailRow> {
    return getParentCompanyEmailSettings(companyId);
  }
  async ensure(utilityCompanyId: string): Promise<PortalEmailRow> {
    return ensureUtilityIntegrationSettings(utilityCompanyId);
  }
  async update(utilityCompanyId: string, data: PortalEmailUpdate): Promise<PortalEmailRow> {
    return prisma.utilityCompanyIntegrationSettings.update({ where: { utilityCompanyId }, data });
  }
  async remove(utilityCompanyId: string): Promise<void> {
    await clearUtilityEmailOverride(utilityCompanyId);
  }
}

@Injectable()
export class PrismaPortalSms implements PortalSmsPort {
  async find(utilityCompanyId: string): Promise<PortalSmsRow | null> {
    return prisma.utilityCompanySmsSettings.findUnique({ where: { utilityCompanyId } });
  }
  async ofCompany(companyId: string): Promise<PortalSmsRow | null> {
    return prisma.companySmsSettings.findUnique({ where: { companyId } });
  }
  async create(utilityCompanyId: string, data: PortalSmsRow): Promise<PortalSmsRow> {
    // ADR-054: on PostgreSQL the row names its Company, the Utility Company's parent.
    return prisma.utilityCompanySmsSettings.create({ data: await withAddedCompanyIdFrom({ utilityCompanyId, ...data }, () => parentCompanyIdOf(utilityCompanyId)) });
  }
  async update(utilityCompanyId: string, data: PortalSmsRow): Promise<PortalSmsRow> {
    return prisma.utilityCompanySmsSettings.update({ where: { utilityCompanyId }, data });
  }
  async remove(utilityCompanyId: string): Promise<void> {
    await clearUtilitySmsOverride(utilityCompanyId);
  }
}

@Injectable()
export class SessionPortalWhatsApp implements PortalWhatsAppPort {
  private ownRow(utilityCompanyId: string) {
    return prisma.utilityCompanyWhatsAppSettings.findUnique({ where: { utilityCompanyId } });
  }
  private companyRow(companyId: string) {
    return prisma.companyWhatsAppSettings.findUnique({ where: { companyId } });
  }
  /** The property company's settings as its own service is shown them: without the Company's webhook token. */
  private async companyView(companyId: string) {
    return { ...companyRowToPayload(await this.companyRow(companyId)), webhookVerifyToken: null };
  }
  private scopeOf({ utilityCompanyId, parentCompanyId, isOwnCompanyUtility }: ProviderIntegration) {
    return resolveWhatsAppScopeForUtility(utilityCompanyId, parentCompanyId, isOwnCompanyUtility);
  }

  async current(of: ProviderIntegration): Promise<{ view: PortalWhatsAppView; isPersisted: boolean }> {
    const own = await this.ownRow(of.utilityCompanyId);
    const scope = await this.scopeOf(of);
    const base = !own && of.isOwnCompanyUtility ? await this.companyView(of.parentCompanyId) : utilityRowToPayload(own);
    return { view: await mergeWhatsAppWebState(scope, base), isPersisted: Boolean(own) };
  }
  async revert(of: ProviderIntegration): Promise<PortalWhatsAppView> {
    await clearUtilityWhatsAppOverride(of.utilityCompanyId);
    const company = await this.companyView(of.parentCompanyId);
    return mergeWhatsAppWebState(await this.scopeOf(of), company);
  }
  async hasOwn(utilityCompanyId: string): Promise<boolean> {
    return hasUtilityWhatsAppOverride(utilityCompanyId);
  }
  async isLinked(utilityCompanyId: string): Promise<boolean> {
    return (await this.ownRow(utilityCompanyId))?.webStatus === "ready";
  }
  async isUsedPhoneLinked(of: ProviderIntegration): Promise<boolean> {
    const own = await this.ownRow(of.utilityCompanyId);
    const company = await this.companyRow(of.parentCompanyId);
    return (of.isOwnCompanyUtility ? (own ?? company) : own)?.webStatus === "ready";
  }
  async setEnabled(of: ProviderIntegration, enabled: boolean): Promise<PortalWhatsAppView> {
    const saved = await prisma.utilityCompanyWhatsAppSettings.update({ where: { utilityCompanyId: of.utilityCompanyId }, data: { enabled } });
    return mergeWhatsAppWebState(await this.scopeOf(of), utilityRowToPayload(saved));
  }
  async connect(of: ProviderOf): Promise<PortalWhatsAppLink> {
    return beginWhatsAppWebConnection(utilityScope(of.utilityCompanyId, of.parentCompanyId));
  }
  async connectAfterError(of: ProviderOf): Promise<PortalWhatsAppLink | null> {
    return resolveWhatsAppConnectAfterError(utilityScope(of.utilityCompanyId, of.parentCompanyId));
  }
  async disconnect(of: ProviderOf): Promise<PortalWhatsAppView> {
    await disconnectWhatsAppScope(utilityScope(of.utilityCompanyId, of.parentCompanyId));
    return utilityRowToPayload(null);
  }
  async sendText(of: ProviderIntegration, toPhone: string, message: string): Promise<void> {
    const scope = await this.scopeOf(of);
    await sendWhatsAppWebMessage(sessionKeyFromScope(scope), toPhone, message, buildWhatsAppHooks(scope));
  }
}

@Injectable()
export class PrismaPortalDocuments implements PortalDocumentsPort {
  async form(utilityCompanyId: string): Promise<{ settings: PortalDocumentSettings; effective: unknown; isPersisted: boolean; isOwnCompanyUtility: boolean; usesParentDefaults: boolean }> {
    return getUtilityPdfSettingsFormPayload(utilityCompanyId);
  }
  async isOwnService(utilityCompanyId: string): Promise<boolean | null> {
    const utility = await prisma.utilityCompany.findFirst({ where: { id: utilityCompanyId, isDeleted: false }, select: { isOwnCompanyUtility: true, parentCompanyId: true } });
    return utility ? utility.isOwnCompanyUtility : null;
  }
  async effective(utilityCompanyId: string): Promise<unknown> {
    return resolveEffectiveUtilityPdfContext(utilityCompanyId);
  }
  async save(utilityCompanyId: string, data: Record<string, string | boolean | number | null>): Promise<PortalDocumentSettings> {
    await getOrCreateUtilityPdfSettings(utilityCompanyId);
    return prisma.utilityCompanyPdfSettings.update({ where: { utilityCompanyId }, data });
  }
}
