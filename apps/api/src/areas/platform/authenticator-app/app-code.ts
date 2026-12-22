import crypto from "node:crypto";

/*
 * THE SIX-DIGIT CODE OF AN AUTHENTICATOR APP (RFC 6238, TOTP): HMAC-SHA1 of the number of 30-second steps since 1970,
 * cut to six digits as RFC 4226 says. Written on Node's own crypto, so no package is added: the whole algorithm is the
 * twenty lines below, and app-code.test.ts proves them against the RFC's own test vectors.
 *
 * A code is accepted in its own step and in the step before and after it (a phone's clock may be a little off), and
 * once only: the step a code was accepted in is stored, and only a later step is accepted after it (app-store.ts).
 *
 * Pure: no database, no setting.
 */
export const APP_CODE_DIGITS = 6;
export const APP_CODE_STEP_SECONDS = 30;
/** Steps either side of now that are still accepted. */
export const APP_CODE_WINDOW = 1;
/** The secret: 20 random bytes (160 bits), the length RFC 4226 recommends for HMAC-SHA1. */
export const APP_SECRET_BYTES = 20;
/** Recovery codes made at once, each used once. */
export const RECOVERY_CODE_COUNT = 10;

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 4648 base32 without padding: how an app is given its key by hand. */
export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

/** Reads base32 as an app writes it: any case, spaces and padding ignored. Null when a letter is not base32. */
export function base32Decode(text: string): Buffer | null {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = BASE32.indexOf(ch);
    if (i < 0) return null;
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** RFC 4226 HOTP: the code of one counter value. `algorithm` and `digits` are there for the RFC's test vectors. */
export function hotp(key: Buffer, counter: number, digits = APP_CODE_DIGITS, algorithm: "sha1" | "sha256" | "sha512" = "sha1"): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const mac = crypto.createHmac(algorithm, key).update(message).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const binary = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** digits).padStart(digits, "0");
}

/** The step a moment falls in. */
export const stepAt = (ms: number): number => Math.floor(ms / 1000 / APP_CODE_STEP_SECONDS);

/** The code an app shows at a moment. */
export const codeAt = (key: Buffer, ms: number): string => hotp(key, stepAt(ms));

/**
 * The step whose code this is, of now and the steps either side; null when none. Every candidate is compared, in
 * constant time, so the answer takes as long whichever matches.
 */
export function stepOfCode(key: Buffer, code: string, ms: number): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const now = stepAt(ms);
  let found: number | null = null;
  for (let step = now - APP_CODE_WINDOW; step <= now + APP_CODE_WINDOW; step++) {
    if (crypto.timingSafeEqual(Buffer.from(hotp(key, step)), Buffer.from(code)) && found === null) found = step;
  }
  return found;
}

/** A new secret for one login's app. */
export const newAppSecret = (): Buffer => crypto.randomBytes(APP_SECRET_BYTES);

/** The address an app reads from the QR code (the Key Uri Format the authenticator apps share). */
export function otpauthUrl(issuer: string, account: string, key: Buffer): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const query = new URLSearchParams({ secret: base32Encode(key), issuer, algorithm: "SHA1", digits: String(APP_CODE_DIGITS), period: String(APP_CODE_STEP_SECONDS) });
  return `otpauth://totp/${label}?${query.toString()}`;
}

/** Twelve letters of base32 (60 bits) in three groups of four, e.g. "K7QP-A3MZ-XD2B". */
export function newRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes = new Set<string>();
  while (codes.size < count) {
    const letters = base32Encode(crypto.randomBytes(8)).slice(0, 12);
    codes.add(letters.match(/.{4}/g)!.join("-"));
  }
  return [...codes];
}

/** A recovery code as typed: any case, the dashes and spaces optional. */
export const normaliseRecoveryCode = (typed: string): string => typed.toUpperCase().replace(/[^A-Z2-7]/g, "");
