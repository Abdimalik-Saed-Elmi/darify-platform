---
name: multi-channel-notify
description: Fan-out notifications across in-app, socket, email, and SMS with per-user prefs and delivery dedupe. Use when building notifyMany, notification channels, or unread in-app alerts.
---

# Multi-Channel Notify

Orchestrator pattern — domain code calls one function; channels are swappable.

## Shape

```typescript
notifyMany({
  userIds: string[],
  type: string,           // project enum/string
  title: string,
  body: string,
  data?: Record<string, unknown>,
  channels?: Array<"IN_APP" | "EMAIL" | "SMS" | "SOCKET">,
  dedupeKey?: string,     // prevent duplicate sends
})
```

## Pipeline

1. Load users + notification preferences + tenant channel toggles (email/SMS enabled?)
2. Map notification `type` → category for pref checks (define categories per product)
3. For each user × channel:
   - Skip if pref/tenant disables
   - Skip if `dedupeKey` already delivered (`NotificationDelivery` row)
   - Send → write delivery status `SENT` / `FAILED`
4. `IN_APP`: insert `Notification` row then `SOCKET` emit to user room

## Channels (implement as separate modules)

| Channel | Responsibility |
|---------|----------------|
| `in-app` | Persist notification |
| `socket` | `io.to(userId).emit("notification", payload)` |
| `email` | Tenant SMTP or platform mailer |
| `sms` | Provider adapter (e.g. Hormuud) |

## Minimal Prisma ideas

- `Notification` — userId, type, title, body, data, readAt, createdAt
- `NotificationPreference` — per-user category booleans
- `NotificationDelivery` — userId, channel, dedupeKey, status, unique(dedupeKey+userId+channel)

Keep type enums **project-specific** (do not copy rent/lease/maintenance unless relevant).

## Checklist

- [ ] Single `notifyMany` entry for features
- [ ] Dedupe keys for cron reminders
- [ ] Never block HTTP on slow SMS/email — queue or `void` with logging if acceptable
