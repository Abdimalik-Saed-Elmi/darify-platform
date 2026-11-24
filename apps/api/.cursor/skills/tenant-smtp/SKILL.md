---
name: tenant-smtp
description: Per-tenant Resend email config (API key encrypted, from address, verify + test send). Legacy SMTP helpers remain in smtp.service.ts. Use when adding company email settings or sending mail via tenant credentials.
---

# Tenant email (Resend)

Each tenant stores a Resend API key (encrypted — see `credentials-at-rest`) plus from email/name, and sends via `resend.emails.send`.

## Config type

```typescript
type ResendConfig = {
  apiKey: string;
  fromEmail: string;
  fromName?: string | null;
};
```

## Helpers (`resend.service.ts`)

```typescript
buildResendConfig(input) → ResendConfig
verifyResendApiKey(apiKey) // resend.domains.list()
sendResendMessage(cfg, { to, subject, html?, text?, attachments? })
sendResendTestMessage(cfg, to)
```

Resolve from company/utility settings: `company-email.ts` → `resolveCompanyResendConfig` / `resolveUtilityResendConfig`.

## Settings API pattern

- GET settings (mask key → `hasApiKey`)
- PUT settings (encrypt `apiKey`; keep old if blank)
- POST test (send via Resend)

Persist `emailLastVerifiedAt` on successful verify/test.

## Checklist

- [ ] Encrypt Resend API key at rest (`resendApiKeyEncrypted`)
- [ ] Verify API key before marking configured
- [ ] Notifications/reminders/receipts call `sendResendMessage` with tenant cfg
