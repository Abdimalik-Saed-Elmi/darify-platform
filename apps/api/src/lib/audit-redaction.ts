/**
 * Secret values never enter or leave the audit log.
 *
 * The audit images (`oldData`, `newData`) and `metadata` often hold a whole record as it was read. The value of
 * a secret field is replaced by `<redacted>`, by NAME, at any depth, when a row is written (audit-log-writer.ts, audit-logger.ts) and again when
 * a row is returned, because rows written earlier stay as they are.
 *
 * The name stays, as in process-fault.ts, so a reader sees that something was there; an empty value stays empty.
 * Names are matched exactly, so a fact ABOUT a secret (`apiPasswordSet: true`, `updatedFields: ["password"]`) is kept.
 * audit-redaction.test.ts reads both Prisma schemas and fails when a secret-looking column is neither here nor listed
 * there as harmless.
 */

/** Columns that hold a credential, a hash of one, or the ciphertext of one. */
export const SECRET_COLUMNS = [
  "accessTokenEncrypted",
  "apiKeyEncrypted",
  "apiPasswordEncrypted",
  "dlrWebhookSecret",
  "emailPassword",
  "password",
  "resendApiKeyEncrypted",
  "smsApiPasswordEncrypted",
  "smtpPasswordEncrypted",
  "tokenHash",
  "webhookSecret",
  "webhookSigningSecretEncrypted",
  "webhookVerifyToken",
  "whatsappAccessTokenEncrypted",
  "whatsappWebhookVerifyToken",
] as const;

/** The same secrets under the names a request body gives them. No column has these names. */
const SECRET_REQUEST_FIELDS = [
  "accessToken",
  "apiKey",
  "apiPassword",
  "confirmPassword",
  "currentPassword",
  "newPassword",
  "oldPassword",
  "otp",
  "refreshToken",
] as const;

/** process-fault.ts's marker. Not imported: that file imports the audit writer, which imports this one. */
export const REDACTED_SECRET = "<redacted>";

const SECRET_FIELDS: ReadonlySet<string> = new Set([...SECRET_COLUMNS, ...SECRET_REQUEST_FIELDS]);

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

/**
 * `value` with its secret values replaced. The input is never changed. A value with nothing to hide is returned as it is,
 * and only plain objects and arrays are walked, so a Date or a Decimal reaches Prisma untouched.
 */
export function redactSecrets<T>(value: T): T {
  if (Array.isArray(value)) {
    const items = value.map((item) => redactSecrets(item));
    return (items.some((item, i) => item !== value[i]) ? items : value) as T;
  }
  if (!isPlainObject(value)) return value;
  let changed = false;
  const copy: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    const hide = SECRET_FIELDS.has(key) && field !== null && field !== undefined && field !== "";
    const shown = hide ? REDACTED_SECRET : redactSecrets(field);
    if (shown !== field) changed = true;
    copy[key] = shown;
  }
  return (changed ? copy : value) as T;
}

/** An AuditLog row as it may be returned: its two images and its metadata with their secret values hidden. */
export function auditRowForResponse<T extends { oldData?: unknown; newData?: unknown; metadata?: unknown }>(row: T): T {
  return {
    ...row,
    oldData: redactSecrets(row.oldData),
    newData: redactSecrets(row.newData),
    metadata: redactSecrets(row.metadata),
  };
}
