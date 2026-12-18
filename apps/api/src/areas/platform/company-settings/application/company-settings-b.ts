/**
 * THE APPLICATION PORTS OF COMPANY SETTINGS B ON NESTJS (issue #233, P2-19): the alert, document, job-demo and logo settings
 * of the admin mount. Phase 2 preserves Express behaviour: each handler's checks, in their order, are the presentation
 * layer's. KEPT ON PURPOSE, pinned by the handover test: GET /settings/notifications makes a missing CompanySettings row;
 * the logo is stored, then its Document, then the Company's row, with no transaction.
 */
export type AlertSettings = { id: string; maintenanceAlertsEnabled: boolean };
export interface AlertSettingsPort {
  /** The Company's CompanySettings row, made with the defaults when there is none. */
  getOrCreate(companyId: string): Promise<AlertSettings>;
  update(companyId: string, data: { maintenanceAlertsEnabled?: boolean }): Promise<AlertSettings>;
}

export type DocumentSettings = { pdfHeaderLogoUrl?: string | null } & Record<string, unknown>;
export interface DocumentSettingsPort {
  /** The stored settings, or ones made up from the Company's details (not stored); null when there is no such Company. */
  form(companyId: string): Promise<{ settings: DocumentSettings; effective: unknown; isPersisted: boolean } | null>;
  /** What the Company's documents are drawn from now: its own settings over its details over the defaults. */
  effective(companyId: string): Promise<unknown>;
  /** Writes the fields sent, the row made first when there is none. */
  save(companyId: string, data: Record<string, string | boolean | number | null>): Promise<DocumentSettings>;
}

/** TEMPORARY (job-demo): a demo e-mail and WhatsApp message the background job sends when it is due. */
export type DemoMessage = {
  id: string;
  companyId: string;
  scheduledAt: Date;
  message: string;
  emailTo: string;
  whatsappTo: string;
  status: string;
  error: string | null;
  createdById: string | null;
  createdAt: Date;
  sentAt: Date | null;
};
export interface DemoMessagesPort {
  list(companyId: string, limit: number): Promise<DemoMessage[]>;
  /** The signed-in user's own address and phone, the form's defaults. */
  contactOf(userId: string): Promise<{ email: string; phone: string | null } | null>;
  schedule(input: { companyId: string; scheduledAt: Date; message: string; emailTo: string; whatsappTo: string; createdById: string | null }): Promise<DemoMessage>;
}

/** An uploaded file, as the upload middleware holds it. */
export type UploadedLogo = { originalname: string; size: number; mimetype: string };
export type CompanyProfile = { name: string; logo: string | null; updatedAt: Date } & Record<string, unknown>;
export type LogoActor = { userId?: string; name?: string; email?: string; role?: string; ipAddress?: string; userAgent?: string };
export interface CompanyLogoPort {
  find(companyId: string): Promise<{ name: string; logo: string | null } | null>;
  store(file: UploadedLogo, companyId: string, meta: { name: string; description: string; uploadedBy: string }): Promise<{ ok: true; url: string } | { ok: false; error?: string }>;
  /** The Document row that keeps the uploaded logo. */
  recordDocument(input: { companyId: string; name: string; description: string; url: string; file: UploadedLogo; uploadedById: string }): Promise<void>;
  setLogo(companyId: string, url: string): Promise<CompanyProfile>;
  audit(companyId: string, before: string | null, after: CompanyProfile, actor: LogoActor): Promise<void>;
}

export const ALERT_SETTINGS = Symbol("COMPANY_ALERT_SETTINGS");
export const DOCUMENT_SETTINGS = Symbol("COMPANY_DOCUMENT_SETTINGS");
export const DEMO_MESSAGES = Symbol("COMPANY_DEMO_MESSAGES");
export const COMPANY_LOGO = Symbol("COMPANY_LOGO");
