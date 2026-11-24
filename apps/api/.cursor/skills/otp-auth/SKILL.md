---
name: otp-auth
description: Login OTP flow with hashed codes, TTL, attempt limits, and rate limiting. Use when adding 2FA OTP, email verification codes, or LOGIN_ENV-gated OTP after password login.
---

# OTP Auth

Password login → optional OTP → JWT. Keep OTP **hashed** (bcrypt); return plaintext only once to the email/SMS sender.

## Defaults

| Setting | Value |
|---------|-------|
| Length | 6 digits |
| TTL | 10 minutes |
| Max verify attempts | 5 |
| Request rate | 3 per email / 15 min |

## API

```typescript
createOTP(email, userId?) → { otp, expiresAt }  // throws OTP_RATE_LIMIT_EXCEEDED:seconds
validateOTP(email, otp) → { valid, error?, loginOTP? }
markOTPAsUsed(id)
checkOTPRateLimit(email) → { allowed, retryAfter? }
```

## Login gating (optional env)

```text
LOGIN_ENV=development  → skip OTP
LOGIN_ENV=production   → require OTP for all
LOGIN_ENV=test         → require only for selected roles (project-defined)
```

## Flow

1. `POST /auth/login` — validate credentials
2. If OTP required → `createOTP` → send via email/SMS service → `{ otpSent: true, email, expiresAt }`
3. `POST /auth/verify-otp` — `validateOTP` → issue JWT cookie + body token → `markOTPAsUsed`
4. Invalidate prior unused OTPs for that email on create

## Storage warning

In-memory store is fine for single-node/dev. For multi-instance use **Redis** or a `LoginOTP` Prisma model with the same fields: `email`, `otpHash`, `expiresAt`, `attempts`, `isUsed`, `userId`.

## Security

- Rate-limit both login and verify-otp routes
- Generic errors to client; log details server-side
- Never persist plaintext OTP
