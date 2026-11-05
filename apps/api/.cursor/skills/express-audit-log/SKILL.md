---
name: express-audit-log
description: Request-scoped audit logging to Prisma with create/update/delete helpers and optional response-intercept middleware. Use when adding audit trails, activity logs, or failed-login logging.
---

# Express Audit Log

## Model (adapt fields)

```prisma
model AuditLog {
  id         String   @id @default(auto()) @map("_id") @db.ObjectId
  action     String   // CREATE | UPDATE | DELETE | LOGIN_FAILED | ...
  entityType String
  entityId   String?
  userId     String?
  ip         String?
  userAgent  String?
  oldData    Json?
  newData    Json?
  metadata   Json?
  createdAt  DateTime @default(now())
}
```

## Logger from request

```typescript
createAuditLogger(req) → {
  log({ action, entityType, entityId?, oldData?, newData?, metadata? })
  logCreate(entityType, entityId, newData)
  logUpdate(entityType, entityId, oldData, newData)
  logDelete(entityType, entityId, oldData)
}

quickAuditLog(...)           // without full req context
logFailedLoginAttempt(req, email, reason)
```

Pull `userId` from `req.user`, IP from `req.ip` / `X-Forwarded-For` (needs `trust proxy`).

## Optional middleware

Wrap `res.json` on mutating methods; if `body.success`, write audit with `entityType` from route config. Prefer **explicit** controller calls for important mutations — middleware is best-effort.

## Rules

- Never store passwords / secrets in `oldData`/`newData`
- Index `entityType`, `userId`, `createdAt`
- Entity type strings are **project-defined**
