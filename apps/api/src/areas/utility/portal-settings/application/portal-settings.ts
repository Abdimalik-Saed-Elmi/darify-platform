import type { ProviderIntegration, ProviderSettingsUpdate } from "../domain/portal-settings";

/**
 * THE APPLICATION PORTS OF THE UTILITY PORTAL'S SETTINGS ON NESTJS (issue #233, P2-19). The outside providers, the
 * credential cipher and the request-fault alarm are Company settings' own ports
 * (src/areas/platform/company-settings/application/company-settings.ts): the same providers, the same key.
 *
 * Phase 2 preserves Express behaviour: each handler's checks, in their order, are the presentation layer's. KEPT ON PURPOSE,
 * each pinned by the handover test:
 *   - every portal request, a read too, writes a UTILITY_ADMIN's missing `utilityCompanyIds` (the legacy one-provider users);
 *   - { useCompanyDefaults: true } REMOVES the provider's own settings row (for an "own service" only);
 *   - PUT /utility/settings/email SAVES before it verifies the key, so a refused key leaves the row already changed;
 *   - an unset e-mail row reads the property company's CompanySettings, made when it has none.
 */
export type PortalProvider = { id: string; type: string };
export type PortalContext = { userId: string; utilityCompanyId: string; parentCompanyId: string; assignedUtilityCompanyIds: string[]; utilityCompany: PortalProvider };
export type ProviderSettings = { id: string; name: string; type: string } & Record<string, unknown>;

export interface PortalProvidersPort {
  /** The provider this user works for now: the one requested when it is assigned, else the active one, else the first. */
  context(userId: string, requestedId: string): Promise<{ ok: true; ctx: PortalContext } | { ok: false; error: string }>;
  /** The active providers assigned to the user, each marked when it is the stored active one. */
  assigned(userId: string): Promise<Record<string, unknown>[]>;
  /** False, and nothing written, when the provider is not assigned to the user or is not active. */
  setActive(userId: string, utilityCompanyId: string): Promise<boolean>;
  settings(utilityCompanyIds: string[]): Promise<ProviderSettings[]>;
  findActive(utilityCompanyId: string): Promise<PortalProvider | null>;
  update(utilityCompanyId: string, data: ProviderSettingsUpdate): Promise<ProviderSettings>;
  /** Null when the provider is gone. */
  integration(utilityCompanyId: string): Promise<ProviderIntegration | null>;
}

/** The e-mail columns, of a provider's own row or of its property company's. */
export type PortalEmailRow = { id: string; fromName: string | null; emailAddress: string | null; resendApiKeyEncrypted: string | null; emailLastVerifiedAt: Date | null };
export type PortalEmailUpdate = { fromName?: string | null; emailAddress?: string | null; resendApiKeyEncrypted?: string; emailLastVerifiedAt?: Date };
export interface PortalEmailPort {
  find(utilityCompanyId: string): Promise<PortalEmailRow | null>;
  /** The property company's row, made with the defaults when there is none. */
  ofCompany(companyId: string): Promise<PortalEmailRow>;
  /** The provider's own row, made with the defaults when there is none. */
  ensure(utilityCompanyId: string): Promise<PortalEmailRow>;
  update(utilityCompanyId: string, data: PortalEmailUpdate): Promise<PortalEmailRow>;
  /** REMOVES the provider's own row. */
  remove(utilityCompanyId: string): Promise<void>;
}

export type PortalSmsRow = { username: string; apiPasswordEncrypted: string; senderId: string; dlrWebhookSecret: string | null; lastVerifiedAt: Date | null };
export interface PortalSmsPort {
  find(utilityCompanyId: string): Promise<PortalSmsRow | null>;
  ofCompany(companyId: string): Promise<PortalSmsRow | null>;
  create(utilityCompanyId: string, data: PortalSmsRow): Promise<PortalSmsRow>;
  update(utilityCompanyId: string, data: PortalSmsRow): Promise<PortalSmsRow>;
  /** REMOVES the provider's own row. */
  remove(utilityCompanyId: string): Promise<void>;
}

/** The WhatsApp settings as the routes answer them (whatsapp-settings.helper.ts WhatsAppSettingsPayload). */
export type PortalWhatsAppView = { configured: boolean; enabled: boolean; webStatus: string } & Record<string, unknown>;
export type PortalWhatsAppLink = { live: { webStatus: string; qrCode?: string; error?: string }; base: PortalWhatsAppView; message: string };
/** A provider and the Company it serves. */
export type ProviderOf = Pick<ProviderIntegration, "utilityCompanyId" | "parentCompanyId">;
export interface PortalWhatsAppPort {
  /** The settings in use with the live session's state over them, and whether the provider has a row of its own. */
  current(of: ProviderIntegration): Promise<{ view: PortalWhatsAppView; isPersisted: boolean }>;
  /** REMOVES the provider's own row, then answers the property company's settings. */
  revert(of: ProviderIntegration): Promise<PortalWhatsAppView>;
  hasOwn(utilityCompanyId: string): Promise<boolean>;
  /** Whether the provider's OWN phone is linked. */
  isLinked(utilityCompanyId: string): Promise<boolean>;
  /** Whether the phone in use is linked: its own, or the property company's for an "own service" without one. */
  isUsedPhoneLinked(of: ProviderIntegration): Promise<boolean>;
  setEnabled(of: ProviderIntegration, enabled: boolean): Promise<PortalWhatsAppView>;
  connect(of: ProviderOf): Promise<PortalWhatsAppLink>;
  /** After a failed connect: the session it left, when one is linked or being linked, else null. */
  connectAfterError(of: ProviderOf): Promise<PortalWhatsAppLink | null>;
  disconnect(of: ProviderOf): Promise<PortalWhatsAppView>;
  sendText(of: ProviderIntegration, toPhone: string, message: string): Promise<void>;
}

export type PortalDocumentSettings = { pdfHeaderLogoUrl?: string | null } & Record<string, unknown>;
export interface PortalDocumentsPort {
  /** The settings the form shows: the provider's, or its property company's for an "own service". Throws when it is gone. */
  form(utilityCompanyId: string): Promise<{ settings: PortalDocumentSettings; effective: unknown; isPersisted: boolean; isOwnCompanyUtility: boolean; usesParentDefaults: boolean }>;
  /** Whether it is an "own service"; null when the provider is gone. */
  isOwnService(utilityCompanyId: string): Promise<boolean | null>;
  effective(utilityCompanyId: string): Promise<unknown>;
  /** Writes the fields sent, the row made first when there is none. */
  save(utilityCompanyId: string, data: Record<string, string | boolean | number | null>): Promise<PortalDocumentSettings>;
}

export const PORTAL_PROVIDERS = Symbol("PORTAL_PROVIDERS");
export const PORTAL_EMAIL = Symbol("PORTAL_EMAIL");
export const PORTAL_SMS = Symbol("PORTAL_SMS");
export const PORTAL_WHATSAPP = Symbol("PORTAL_WHATSAPP");
export const PORTAL_DOCUMENTS = Symbol("PORTAL_DOCUMENTS");
