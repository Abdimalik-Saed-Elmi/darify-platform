import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

const ALGO = "aes-256-gcm";

function deriveKey(): Buffer {
  const raw = process.env.SMS_CREDENTIALS_KEY?.trim();
  if (!raw) {
    throw new Error(
      "SMS_CREDENTIALS_KEY is not configured; cannot encrypt or decrypt Hormuud credentials.",
    );
  }
  return createHash("sha256").update(raw, "utf8").digest();
}

export function encryptSmsSecret(plain: string): string {
  const key = deriveKey();
  const iv = randomBytes(16);
  const cipher = createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64");
}

export function decryptSmsSecret(blob: string): string {
  const key = deriveKey();
  const buf = Buffer.from(blob, "base64");
  if (buf.length < 33) {
    throw new Error("Invalid encrypted credential payload");
  }
  const iv = buf.subarray(0, 16);
  const tag = buf.subarray(16, 32);
  const data = buf.subarray(32);
  const decipher = createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString(
    "utf8",
  );
}

export function isSmsCryptoConfigured(): boolean {
  return Boolean(process.env.SMS_CREDENTIALS_KEY?.trim());
}
