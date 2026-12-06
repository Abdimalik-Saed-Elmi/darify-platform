# Issue #125 - an expired login answers TOKEN_EXPIRED: the patch for the live system

**Owner ruling, 6 Dec 2026:** fix now, on both systems, as a deliberate, recorded behaviour change. The
owner applies this patch to the live system himself.

## The defect

`authenticate` (`apps/api/src/middlewares/auth.ts`, the `catch` block at the end of the function) tested
`jwt.JsonWebTokenError` before `jwt.TokenExpiredError`. In `jsonwebtoken`, `TokenExpiredError` **extends**
`JsonWebTokenError`, so an expired token matched the first test and answered `INVALID_TOKEN`; the
`TOKEN_EXPIRED` branch below it could never run.

## The change (live system: the same file, the same block)

Move the `TokenExpiredError` block **above** the `JsonWebTokenError` block. Nothing else changes.

```ts
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      res.status(401).json({
        success: false,
        error: 'Token has expired. Please login again.',
        code: 'TOKEN_EXPIRED'
      });
      return;
    }

    if (error instanceof jwt.JsonWebTokenError) {
      res.status(401).json({
        success: false,
        error: 'Invalid token.',
        code: 'INVALID_TOKEN'
      });
      return;
    }
    // ... the AUTH_ERROR 500 below is unchanged
```

## Before and after

| Request | Before | After |
|---|---|---|
| A token whose `exp` has passed | 401 `{"success":false,"error":"Invalid token.","code":"INVALID_TOKEN"}` | 401 `{"success":false,"error":"Token has expired. Please login again.","code":"TOKEN_EXPIRED"}` |
| A malformed or wrongly signed token | 401 `INVALID_TOKEN` | 401 `INVALID_TOKEN` (unchanged) |
| A valid, revoked, deleted-user or inactive-user token | unchanged | unchanged |

The status stays 401 in every case, so any client that logs out on a 401 behaves exactly as before. The
web app does not branch on either code (searched 6 Dec 2026: no `INVALID_TOKEN` / `TOKEN_EXPIRED`
reference in `apps/web` or `packages`).

## The test

`apps/api/src/middlewares/auth.test.ts`, "expired token: 401 TOKEN_EXPIRED" (red before the change, green
after) and "wrongly signed token: still 401 INVALID_TOKEN". On the live system, the quick manual check is:
sign in, wait for the token to expire (or sign one with a past `exp`), call any authenticated route, and
read `code` in the 401 body.

## Not changed

`apps/api/src/middlewares/applicationAuth.ts` has the same ordering defect, but nothing imports it (no
route mounts `authenticateApplicationUser`); it is left as is and noted on the PR.
