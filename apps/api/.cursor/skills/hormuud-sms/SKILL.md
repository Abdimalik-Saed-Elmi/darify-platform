---
name: hormuud-sms
description: Integrate Hormuud SMS (OAuth password token, send, phone normalize, DLR webhook, logged outbound). Use when adding Hormuud, Somali SMS, SMS settings, delivery receipts, or bulk SMS send.
---

# Hormuud SMS

Provider adapter + optional DB-logged outbound. Pair with `credentials-at-rest` for API passwords.

## Env

```env
HORMUUD_API_BASE=https://smsapi.hormuud.com
CREDENTIALS_ENCRYPTION_KEY=...   # or SMS_CREDENTIALS_KEY
API_PUBLIC_URL=https://api.example.com   # for DLR callback hints
```

## Auth + send

1. `POST {BASE}/token` — `application/x-www-form-urlencoded`  
   `grant_type=password&username=&password=`
2. Cache `access_token` in memory until `expires_in - 60s`
3. Send SMS with Bearer token (Hormuud send endpoint — keep client thin)
4. Normalize MSISDN: digits only; Somalia often `252…`

```typescript
export async function getCachedHormuudToken(username: string, password: string): Promise<string>
export async function sendHormuudSms(input: {
  username: string;
  password: string;
  from: string;      // sender ID
  to: string;
  message: string;
}): Promise<{ messageId?: string; raw: unknown }>
```

## Logged outbound pattern

1. Load tenant SMS settings (decrypt password)
2. Insert `SmsMessage` row `PENDING`
3. Call provider
4. Update `SENT` / `FAILED` + provider message id
5. DLR webhook later → `DELIVERED` / `FAILED`

## DLR webhook

- Public route e.g. `POST /api/v1/webhooks/hormuud`
- Auth via query `?token=` matching stored `dlrWebhookSecret` (or path secret)
- Map provider status codes → your enum
- Idempotent updates by provider `MessageID`

## Settings UI/API

- Save username, senderId, encrypted password
- `POST` test send
- `POST` verify credentials (token fetch)
- Show DLR URL: `{API_PUBLIC_URL}/api/v1/webhooks/hormuud?token=…`

## Checklist

- [ ] Encrypt password at rest
- [ ] Token cache per username
- [ ] Rate-limit test-send endpoints
- [ ] Never log plaintext password or full tokens
