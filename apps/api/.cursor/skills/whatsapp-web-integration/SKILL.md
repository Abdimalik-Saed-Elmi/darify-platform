---
name: whatsapp-web-integration
description: Implement multi-tenant WhatsApp Web (whatsapp-web.js + Puppeteer) and optional Meta Cloud API text sends. Use when adding WhatsApp QR connect, sessions, send message/document, Meta Graph API, or WA settings.
---

# WhatsApp Integration

Portable pattern from Express backends. Prefer **WhatsApp Web** for QR-linked personal/business numbers; use **Meta Cloud API** when the product has a Cloud API phone number ID.

Do **not** hardcode company/utility scopes — use a generic `sessionKey` (tenant id, org id, or `"platform"`).

## Dependencies

```bash
npm i whatsapp-web.js
# Puppeteer comes with whatsapp-web.js; ensure Chromium deps on the host
```

## Architecture

```
In-memory Map<sessionKey, SessionRuntime>
  └─ Client + LocalAuth under .wwebjs_auth/session-{clientId}
Hooks (persist to YOUR DB):
  onReady / onDisconnected / onAuthFailure
```

Session dirs live on disk — **one Node process owns a session**. Multi-instance deploys need sticky routing or a single WA worker.

## Web API surface to implement

| Function | Purpose |
|----------|---------|
| `sessionKeyFromScope(scope)` | Build stable key e.g. `org_${id}` |
| `startWhatsAppWebSession(key, hooks)` | Boot client, emit QR, wait ready |
| `getWhatsAppWebLiveState(key)` | `{ webStatus, qrCode?, linkedPhone?, error? }` |
| `restoreWhatsAppWebSessionIfNeeded(key, hooks)` | Reuse LocalAuth after restart |
| `sendWhatsAppWebMessage(key, to, text)` | Text chat |
| `sendWhatsAppWebDocument(key, to, pdfBase64, filename)` | Media send |
| `disconnectWhatsAppWebSession(key)` | Logout + destroy |
| `forceCleanupWhatsAppSession(key)` | Kill locks / Chromium leftovers |

### Status values

`disconnected | initializing | qr | authenticating | ready | failed`

### Critical ops details

- Clear Puppeteer profile locks (`SingletonLock`, `SingletonSocket`, …) before boot — especially on Windows VPS.
- Ready timeout ≥ 120s when restoring sessions.
- Normalize phones to digits only before `client.sendMessage(`${digits}@c.us`, …)`.
- Validate PDF buffers before document send (magic `%PDF`).
- Persist `webStatus`, `linkedPhone`, encrypted tokens (if Meta) via hooks — keep Prisma models project-specific.

## Meta Cloud API (optional)

```typescript
const GRAPH = process.env.WHATSAPP_GRAPH_API_BASE || "https://graph.facebook.com/v21.0";

// GET /{phoneNumberId}  — verify credentials
// POST /{phoneNumberId}/messages
// body: { messaging_product: "whatsapp", to, type: "text", text: { body } }
// Header: Authorization: Bearer {accessToken}
```

Env: `WHATSAPP_GRAPH_API_BASE` (optional). Store `accessToken` encrypted at rest (see `credentials-at-rest` skill).

## Settings endpoints (typical)

- `GET` status + live QR
- `POST` start / reconnect
- `POST` disconnect
- `POST` test send
- Mode switch: `web` | `meta` (product choice)

## Checklist for a new project

- [ ] Session map + LocalAuth path under `.wwebjs_auth` (gitignore it)
- [ ] Settings table: `connectionMode`, `webStatus`, `linkedPhone`, Meta fields encrypted
- [ ] Admin routes to connect / poll QR / disconnect / test
- [ ] Send helpers used by notifications / receipts
- [ ] Document: single worker or sticky sessions in production
