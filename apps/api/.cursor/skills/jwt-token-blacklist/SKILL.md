---
name: jwt-token-blacklist
description: JWT logout/refresh token blacklist and Redis-backed express-rate-limit with memory fallback. Use when implementing logout revocation, token rotation, or Redis rate limiting.
---

# JWT Token Blacklist + Redis Rate Limit

## Blacklist (logout / refresh rotation)

On logout or refresh: decode JWT `exp`, store token until expiry, reject in `authenticate`.

```typescript
// Map<token, { expiresAt, userId? }> + hourly cleanup
blacklistToken(token, userId?)
checkTokenBlacklist(token) → boolean
blacklistAllUserTokens(userId)  // password change / force logout
```

Wire in auth middleware **before** trusting the user:

```typescript
if (await checkTokenBlacklist(token)) {
  return res.status(401).json({ success: false, code: "TOKEN_REVOKED" });
}
```

### Production note

In-memory Map is **single-process only**. For multiple Node instances, store keys in Redis:

`SET bl:{sha256(token)} 1 EX {secondsUntilExp}`

## Redis rate limiting

```env
REDIS_URL=redis://...
```

```typescript
import rateLimit from "express-rate-limit";
import RedisStore from "rate-limit-redis";

const client = getRedisClient(); // ioredis/node-redis wrapper
const limiter = rateLimit({
  store: client && isRedisConnected()
    ? new RedisStore({ client, prefix: "rl:" } as any)
    : undefined, // memory fallback
  windowMs: 15 * 60 * 1000,
  max: 100,
});
```

Auth routes: stricter limiter (`rl:auth:`, max ~10 / 15 min).

## Checklist

- [ ] Cookie clear + blacklist on logout
- [ ] Refresh rotates: blacklist old, issue new
- [ ] Redis optional — app boots without it
- [ ] Document multi-node blacklist requirement
