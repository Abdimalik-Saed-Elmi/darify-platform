/**
 * COMPANY SETTINGS A (issue #221, P2-18, plan 03 slice 7): the e-mail, SMS and WhatsApp settings' rules that need no
 * database. Moved word for word from EmailSettingsController.ts and SmsSettingsController.ts (Phase 2 preserves Express
 * behaviour).
 */

/** The CompanySettings columns the e-mail settings read. */
export type EmailSettingsRow = {
  id: string;
  fromName: string | null;
  emailAddress: string | null;
  /** The provider key, encrypted. It is answered only as hasApiKey. */
  resendApiKeyEncrypted: string | null;
  emailLastVerifiedAt: Date | null;
};

export type EmailSettingsUpdate = { fromName?: string | null; emailAddress?: string | null; resendApiKeyEncrypted?: string; emailLastVerifiedAt?: Date };

/** A Company's SMS provider credentials, the password encrypted. */
export type SmsSettingsRow = {
  username: string;
  apiPasswordEncrypted: string;
  senderId: string;
  dlrWebhookSecret: string | null;
  lastVerifiedAt: Date | null;
};

/** What the e-mail settings screen is answered: never the key, only whether one is stored. */
export function publicEmailPayload(settings: EmailSettingsRow) {
  const fromEmail = settings.emailAddress;
  const hasApiKey = Boolean(settings.resendApiKeyEncrypted);
  return {
    id: settings.id,
    provider: "resend" as const,
    configured: Boolean(hasApiKey && fromEmail?.trim()),
    fromEmail,
    fromName: settings.fromName,
    hasApiKey,
    emailLastVerifiedAt: settings.emailLastVerifiedAt?.toISOString() ?? null,
    domainHint: "Verify your sending domain in the Resend dashboard before using a custom From address.",
  };
}

/** The columns PUT /settings/email writes for the names and addresses sent; `emailAddress` is the legacy alias of `fromEmail`. */
export function emailFieldsSent(body: { fromName?: string | null; fromEmail?: string | null; emailAddress?: string | null }): EmailSettingsUpdate {
  const data: EmailSettingsUpdate = {};
  if (body.fromName !== undefined) data.fromName = body.fromName || null;
  const from = body.fromEmail !== undefined ? body.fromEmail : body.emailAddress;
  if (from !== undefined) data.emailAddress = from || null;
  return data;
}

/** The delivery-report address to give the SMS provider, with the Company's own webhook secret, or null without one. */
export function dlrWebhookUrl(base: string, secret: string): string | null {
  return base && secret ? `${base}/api/v1/webhooks/hormuud/dlr?token=${encodeURIComponent(secret)}` : null;
}

/** The same address for a Company with no secret yet: the screen shows where one goes. */
export function dlrWebhookUrlWithoutSecret(base: string): string | null {
  return base ? `${base}/api/v1/webhooks/hormuud/dlr?token=<set_secret_in_portal>` : null;
}

/** The webhook secret a save stores: the stored one unless one is sent; blank or null clears it. */
export function dlrSecretToStore(stored: string | null, sent: string | null | undefined): string | null {
  if (sent === undefined) return stored;
  return sent === null || sent === "" ? null : sent.trim();
}
