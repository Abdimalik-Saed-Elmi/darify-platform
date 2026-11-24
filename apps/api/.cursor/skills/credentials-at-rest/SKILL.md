---
name: credentials-at-rest
description: Encrypt integration secrets with AES-256-GCM (iv+tag+ciphertext base64) using an env key. Use when storing SMS passwords, WhatsApp tokens, payment API keys, SMTP passwords, or webhook signing secrets.
---

# Credentials at Rest (AES-256-GCM)

Encrypt secrets before writing to Prisma/DB. Decrypt only in server memory when calling providers.

## Env

```env
# Any long random string; SHA-256-derived to 32-byte key
CREDENTIALS_ENCRYPTION_KEY=change-me-long-random
# Legacy alias used in some apps: SMS_CREDENTIALS_KEY
```

## Implementation

```typescript
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

const ALGO = "aes-256-gcm";

function deriveKey(): Buffer {
  const raw = process.env.CREDENTIALS_ENCRYPTION_KEY?.trim()
    || process.env.SMS_CREDENTIALS_KEY?.trim();
  if (!raw) throw new Error("CREDENTIALS_ENCRYPTION_KEY is not configured");
  return createHash("sha256").update(raw, "utf8").digest();
}

export function encryptSecret(plain: string): string {
  const key = deriveKey();
  const iv = randomBytes(16);
  const cipher = createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64");
}

export function decryptSecret(blob: string): string {
  const key = deriveKey();
  const buf = Buffer.from(blob, "base64");
  if (buf.length < 33) throw new Error("Invalid encrypted credential payload");
  const iv = buf.subarray(0, 16);
  const tag = buf.subarray(16, 32);
  const data = buf.subarray(32);
  const decipher = createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export function isCryptoConfigured(): boolean {
  return Boolean(
    process.env.CREDENTIALS_ENCRYPTION_KEY?.trim() ||
    process.env.SMS_CREDENTIALS_KEY?.trim()
  );
}
```

## Wire-up rules

- DB columns: `apiPasswordEncrypted`, `accessTokenEncrypted`, `apiKeyEncrypted`, …
- API responses: never return plaintext; expose `configured: true` / `last4` only if needed
- On update: if body field is empty/placeholder, keep existing ciphertext
- Fail settings save when crypto env missing

## Use for

SMS provider passwords, WhatsApp Meta tokens, payment keys, SMTP passwords, webhook HMAC secrets.
