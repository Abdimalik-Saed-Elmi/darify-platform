import type { EmailSettingsRow, EmailSettingsUpdate, SmsSettingsRow } from "../domain/company-settings";

/**
 * THE APPLICATION PORTS OF COMPANY SETTINGS A ON NESTJS (issue #221, P2-18): what the four controllers ask of the
 * database, the credential cipher and the outside providers, bound by the module to the infrastructure that does it.
 *
 * Phase 2 preserves Express behaviour: each handler's checks, in their order, are the presentation layer's (where the
 * Express handlers made them). THREE ORDERS ARE KEPT ON PURPOSE, each pinned by the handover test:
 *   - PUT /settings/email SAVES before it verifies the key, so a refused key leaves the row already changed;
 *   - GET /settings/email makes a missing CompanySettings row, and GET /settings/email-templates the default templates;
 *   - DELETE /settings/email-templates/:id REMOVES the row.
 */
export interface EmailSettingsPort {
  /** The Company's CompanySettings row, made with the defaults when there is none. */
  getOrCreate(companyId: string): Promise<EmailSettingsRow>;
  update(companyId: string, data: EmailSettingsUpdate): Promise<EmailSettingsRow>;
}

/** An e-mail template as the routes answer it. */
export type EmailTemplateView = { id: string; isDefault: boolean } & Record<string, unknown>;
export type EmailTemplatePreview = { subject: string; htmlBody: string; vars: Record<string, unknown>; placeholders: readonly string[] };

export interface EmailTemplatesPort {
  readonly placeholders: readonly string[];
  /** The Company's templates, of one type when given; the three defaults are made first when it has none. */
  list(companyId: string, type?: string): Promise<EmailTemplateView[]>;
  find(companyId: string, id: string): Promise<EmailTemplateView | null>;
  create(input: { companyId: string; name: string; type: string; subject: string; htmlBody: string; activate?: boolean }): Promise<EmailTemplateView>;
  update(input: { companyId: string; id: string; name?: string; subject?: string; htmlBody?: string }): Promise<EmailTemplateView | null>;
  /** Makes it the active one of its type, switching the other off, in one transaction. */
  activate(companyId: string, id: string): Promise<EmailTemplateView | null>;
  restoreDefault(companyId: string, id: string): Promise<EmailTemplateView | null>;
  /** REMOVES the row; refused for a default and for the active one. */
  remove(companyId: string, id: string): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Renders the text sent with sample values and the Company's own name; writes nothing. */
  preview(companyId: string, input: { type: string; subject: string; htmlBody: string; vars?: Record<string, string | number | null> }): Promise<EmailTemplatePreview>;
}

export interface SmsSettingsPort {
  find(companyId: string): Promise<SmsSettingsRow | null>;
  create(companyId: string, data: SmsSettingsRow): Promise<SmsSettingsRow>;
  update(companyId: string, data: SmsSettingsRow): Promise<SmsSettingsRow>;
}

/** The WhatsApp settings as the routes answer them (whatsapp-settings.helper.ts WhatsAppSettingsPayload). */
export type WhatsAppSettingsView = { configured: boolean; enabled: boolean; webStatus: string } & Record<string, unknown>;
export type WhatsAppLink = { live: { webStatus: string; qrCode?: string; error?: string }; base: WhatsAppSettingsView; message: string };

export interface WhatsAppSettingsPort {
  /** The stored settings with the live session's state over them; a stored link whose session is gone is restored. */
  current(companyId: string): Promise<WhatsAppSettingsView>;
  /** Whether a phone is linked: the stored row says "ready". */
  isLinked(companyId: string): Promise<boolean>;
  /** Writes enabled, then answers as `current` does. */
  setEnabled(companyId: string, enabled: boolean): Promise<WhatsAppSettingsView>;
  connect(companyId: string): Promise<WhatsAppLink>;
  /** After a failed connect: the session it left, when one is linked or being linked, else null. */
  connectAfterError(companyId: string): Promise<WhatsAppLink | null>;
  disconnect(companyId: string): Promise<WhatsAppSettingsView>;
  sendText(companyId: string, toPhone: string, message: string): Promise<void>;
  /** Logs a test message in OutboundMessage. Never rejects (a failure is a log line), so callers need not await it. */
  logMessage(entry: { companyId: string; sentById?: string; to: string; body: string; status: "SENT" | "FAILED"; error?: string }): Promise<void>;
}

/** The encryption of a stored provider credential (SMS_CREDENTIALS_KEY). */
export interface CredentialCipherPort {
  isConfigured(): boolean;
  encrypt(plain: string): string;
  decrypt(stored: string): string;
  /** A new webhook secret: 24 random bytes, in hex. */
  newWebhookSecret(): string;
}

export type EmailSender = { apiKey: string; fromEmail: string; fromName?: string | null };
export interface EmailProviderPort {
  /** Throws when the provider refuses the key. Sends nothing. */
  verifyKey(apiKey: string): Promise<void>;
  /** Verifies the key, then sends one e-mail. */
  sendTest(input: { sender: EmailSender; to: string; subject: string; message: string }): Promise<unknown>;
}

export interface SmsProviderPort {
  /** Throws when the provider refuses the credentials. */
  checkCredentials(username: string, password: string): Promise<{ expiresInSec?: number }>;
  normalizePhone(raw: string): string | null;
  send(input: { username: string; password: string; mobile: string; message: string; senderid: string; refid: string }): Promise<void>;
}

/** The alarm for a fault a handler answers itself (request-fault.ts). */
export interface RequestFaultsPort {
  report(where: string, fault: unknown): Promise<void>;
}

export const EMAIL_SETTINGS = Symbol("COMPANY_EMAIL_SETTINGS");
export const EMAIL_TEMPLATES = Symbol("COMPANY_EMAIL_TEMPLATES");
export const SMS_SETTINGS = Symbol("COMPANY_SMS_SETTINGS");
export const WHATSAPP_SETTINGS = Symbol("COMPANY_WHATSAPP_SETTINGS");
export const CREDENTIAL_CIPHER = Symbol("COMPANY_SETTINGS_CREDENTIAL_CIPHER");
export const EMAIL_PROVIDER = Symbol("COMPANY_SETTINGS_EMAIL_PROVIDER");
export const SMS_PROVIDER = Symbol("COMPANY_SETTINGS_SMS_PROVIDER");
export const REQUEST_FAULTS = Symbol("COMPANY_SETTINGS_REQUEST_FAULTS");
