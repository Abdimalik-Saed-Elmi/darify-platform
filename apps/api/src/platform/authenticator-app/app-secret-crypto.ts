import crypto from "node:crypto";
import { normaliseRecoveryCode } from "./app-code";

/*
 * WHAT IS STORED OF A LOGIN'S APP, AND UNDER WHICH KEY.
 *
 * The app's secret is stored encrypted with AES-256-GCM, never in the clear: whoever reads the user table alone cannot
 * make a login's codes. The key is not a new setting. It is derived with HKDF-SHA256 from SMS_CREDENTIALS_KEY, the
 * setting that already keeps the saved e-mail, SMS and mobile money passwords (deploy/README.md, step 6), with its own
 * label, so it is a different key from the one those passwords use (sms-credentials-crypto.ts hashes the same setting
 * with plain SHA-256): one setting, two unrelated keys, and neither tells anything about the other.
 *
 * Each secret is bound to its own login (the login's id is the cipher's additional data), so a secret copied into
 * another row does not decrypt there.
 *
 * Recovery codes are stored as an HMAC-SHA256 under a third key derived the same way: the same code always gives the
 * same text, which is what the one-statement removal compares, and without the setting a stolen row cannot be tried.
 *
 * Changing SMS_CREDENTIALS_KEY therefore ends every app and every recovery code, as it ends the saved passwords: each
 * person then sets the app up again. An administrator does it at the next sign-in, and anybody else after an
 * administrator resets their app; an alarm is raised for each (app-unreadable.ts; deploy/README.md says so).
 */
const SETTING = "SMS_CREDENTIALS_KEY";
const VERSION = "v1";

/** Thrown when the setting is empty: no app can be set up or used. */
export class AppKeyMissing extends Error {
  constructor() {
    super(`${SETTING} is not set on the server, so an authenticator app can be neither set up nor used.`);
  }
}

export const appKeyConfigured = (): boolean => Boolean(process.env[SETTING]?.trim());

function derive(label: string): Buffer {
  const raw = process.env[SETTING]?.trim();
  if (!raw) throw new AppKeyMissing();
  return Buffer.from(crypto.hkdfSync("sha256", Buffer.from(raw, "utf8"), Buffer.alloc(0), Buffer.from(`darify ${label} ${VERSION}`, "utf8"), 32));
}

/** The secret, encrypted for this login: "v1:" and base64 of the 12-byte nonce, the 16-byte tag and the cipher text. */
export function sealAppSecret(userId: string, secret: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", derive("authenticator app secret"), iv);
  cipher.setAAD(Buffer.from(userId, "utf8"));
  const body = Buffer.concat([cipher.update(secret), cipher.final()]);
  return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64")}`;
}

/** The secret back; null when it was not sealed for this login under this key (or is not one at all). */
export function openAppSecret(userId: string, sealed: string | null | undefined): Buffer | null {
  if (!sealed?.startsWith(`${VERSION}:`)) return null;
  const key = derive("authenticator app secret");
  try {
    const buf = Buffer.from(sealed.slice(VERSION.length + 1), "base64");
    if (buf.length < 12 + 16 + 1) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
    decipher.setAAD(Buffer.from(userId, "utf8"));
    decipher.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]);
  } catch {
    return null;
  }
}

/** What is stored of a recovery code. */
export function recoveryCodeHash(typed: string): string {
  return crypto.createHmac("sha256", derive("authenticator app recovery code")).update(normaliseRecoveryCode(typed), "utf8").digest("hex");
}
