> **Note 2026-11-07 (ADR-049):** the fixes below stand as code and land on `phase-0/boundaries` (ADR-049 U7). "Deploy, then bake for three working days" is void: this system has no production (V1, V7).

# Tier 1 security fixes: S1, S2, S4

**Date:** 2026-11-06
**Status:** written, tested and committed on local branches. **Not pushed, not merged, not deployed.** S6 is not covered here (separate investigation).
**Decisions:** ADR-034 (Tier 1), ADR-017 (deploy, then bake for three working days before the baseline).

Each fix has two commits. The first adds a test that fails on the current code, and the second adds the fix that makes it pass. Commits are authored as abdimalik, with no attribution trailers.

| Fix | Repo / worktree | Branch | Commits (test → fix) |
|---|---|---|---|
| S1 | sukaan-api `C:\dev\sukaan-wt\tier1-api` | `fix/s1-automation-company-scope` | Six commits, three pairs: `605906e` → `3ef8db1` (run-now scope), `1f86361` → `424bfd0` (membership-expiry variant), `0a5e174` → `60cc85c` (last-run summaries per Company) |
| S4 | sukaan-api `C:\dev\sukaan-wt\tier1-api` | `fix/s4-optional-auth-blacklist` | `c0610dc` → `7e83d23` |
| S2 | sukaan-web `C:\dev\sukaan-wt\tier1-web` | `fix/s2-proxy-image` | `f218594` → `7977796` |

Suite results on each branch:
- **S1:** `npx vitest run` gives 60 files, 693 tests passing (baseline 59 / 684, plus 9 new). `npx tsc --noEmit` is clean.
- **S4:** `npx vitest run` gives 60 files, 695 tests passing (baseline plus 11 new). `npx tsc --noEmit` is clean.
- **S2:** `node --test --experimental-strip-types lib/proxy-image-url.test.mjs` gives 36 of 36 passing. `npx tsc --noEmit` is clean. No test runner was added.

---

## S1: a company ADMIN could run automation jobs for another Company

### What was wrong (verified)
`POST /api/v1/admin/automation/run/:jobName` took `companyId` from `req.query.companyId` before `req.user.companyId`, then called `executeJob(jobName, { companyId })`.

**The schedule gates, and why the param path skipped them.** Every job takes "a `companyId` is set" to mean manual Run now. It then deliberately skips its local-time gates:
- `auto-invoice.job.ts`: the day-of-month and hour gate, and the once-per-local-month gate (`autoInvoiceLastRunAt`). The comment there reads "Manual 'Run now' (companyId set) skips day/hour and month gates; invoice dedupe still prevents duplicates".
- `rent-due-reminders.job.ts`, `rent-overdue.job.ts`, `owner-invoice-overdue.job.ts`: the reminder sending-hours gate (`isReminderHour`).

The settings gates (`automationEnabled`, `autoInvoiceEnabled`, `maintenanceAlertsEnabled`) and the active, non-deleted Company filter are never skipped.

So naming another Company did two things at once: it acted on that Company, and it skipped that Company's schedule.

**Run now for one's own Company is designed to skip the schedule.** That is the point of the button on `app/dashboard/admin/settings/automation/page.tsx`, and it is kept.

**The variant (raised by a parallel investigation, verified).** `membership-expiry.job.ts` ignored `companyId` and called `processExpiredMemberships()` for the whole platform. A company ADMIN pressing Run now therefore marked every Company's overdue membership EXPIRED. With `autoDisableOnExpiry` on, it also set other Companies to `isActive: false`.

**Last-run leak (raised by the independent review, verified).** `runner.ts` kept one `lastRuns` map keyed by job name only. `GET /api/v1/admin/automation/jobs` therefore showed company A's admin the latest Run-now summary of any Company: counts, and error strings of the form `company <id>: …` naming other Companies. It also showed the scheduler's all-Company runs.

### What changed
- `src/controller/admin/automation/AutomationController.ts:36-39`: the Company now comes only from the logged-in user, through `getCompanyIdOrRespond` (the convention in `utils/company-context.ts`).
  - A supplied `?companyId=` is **ignored, not rejected**. This follows the only live precedent, `settings/ThemeColors.Controller.ts:61-64` and `:248-251`, where a request `companyId` is honoured only for `GLOBAL_ADMIN` and otherwise ignored. Every other admin controller never reads a request `companyId` at all. The unmounted `requireCompanyAccess` middleware would 403, but it is dead code.
  - A user with no Company now gets 400 `{ success: false, error: "Company ID required" }`. Before, `companyId: undefined` ran the job for **every** Company.
- `src/services/jobs/runner.ts:32-40`: a new service entry point, `runJobNowForCompany(name, companyId)`. It throws when `companyId` is empty, so a manual run can never fan out to all Companies, even if some future caller skips the route check.
- `src/services/membership.service.ts:146,163` and `src/services/jobs/membership-expiry.job.ts:8`: `processExpiredMemberships({ companyId? })` now filters by Company when given one, the same pattern as every other job. The scheduler passes no `companyId` and still processes all Companies.
  - I chose scoping over "platform staff only" because no platform-staff trigger exists for this job. There is no `/global` route, and the scheduler is off (O1). Read-only mode doesn't depend on this job: `utils/company-access.ts:70-82` derives EXPIRED from `endDate`.
- `src/services/jobs/runner.ts:4-12,22,42-48` and `AutomationController.ts:10-13`: last runs are now keyed by Company and job.
  - `listJobStatuses(companyId)` returns only that Company's own Run-now results.
  - `GET /admin/automation/jobs` takes the Company from the logged-in user. Without one it returns 400 `Company ID required`, the same as run.
  - **Scheduler runs** (no `companyId`) are stored under a separate platform key and are **not listed for any Company**. Their counts are platform-wide and their error strings name other Companies' ids, so they are Company data from another tenant's point of view. No platform-staff view of them exists today; one can read that key later. The scheduler is off (O1), so in practice no admin sees those rows today.

**Platform staff.** `/admin/*` is behind `authorize(UserRole.ADMIN)`, an exact role match, so `GLOBAL_ADMIN` could never reach this endpoint. No platform path relied on `?companyId=`, and none is needed.

### Red (`605906e`, `1f86361`, trimmed)
```
× part A > ignores ?companyId= for another Company ...   → expected [ 'company-b' ] to deeply equal [ 'company-a' ]
× part A > refuses an ADMIN with no Company ...          → expected 200 to be 400
× part A > refuses a company-scoped run ... service layer → TypeError: runJobNowForCompany is not a function
× part B > does not generate another Company's invoices outside its schedule → expected [ 'company-b' ] to not include 'company-b'
✓ part B > keeps manual Run now for the caller's own Company (skips its day/hour gates by design)
× membership-expiry > does not expire or disable another Company → expected 'EXPIRED' to be 'ACTIVE'
```
Red for `0a5e174` (2 failed, 7 passed of 9):
```
× jobs list > company A doesn't see company B's later Run now summary → expected 5 to be 1
× jobs list > a Company that never ran a job sees no last run, not another Company's or the scheduler's → expected { …(6) } to be null
```
### Green (`424bfd0`, then `60cc85c`)
```
✓ src/controller/admin/automation/AutomationController.test.ts (9 tests)
Test Files 60 passed (60) | Tests 693 passed (693)      npx tsc --noEmit → exit 0
```

### Behaviour for legitimate users
- **Run now from the admin settings page:** unchanged. It still runs for the admin's own Company and still skips that Company's day/hour gates. The frontend never sent `companyId`.
- **membership-expiry Run now:** now touches only the admin's own Company. In practice it does almost nothing, because a Company whose membership is overdue is already read-only, and `requireWritableCompany` blocks the POST.
- **Automation log table:** it shows only the admin's own Company's Run-now results. It no longer shows other Companies' runs, and no longer shows scheduler runs (none happen while O1 holds).
  - Last runs are held in memory and are lost on restart, as before.

### Routes affected
`POST /api/v1/admin/automation/run/:jobName` and `GET /api/v1/admin/automation/jobs`.

### Related endpoint checked, unchanged
`POST /api/v1/admin/financial/invoices/auto-generate` (`InvoiceController.ts:1218-1245`). It already takes the Company from `getCompanyIdOrRespond` and never reads a request `companyId`. It has no schedule gates: it is an explicit "generate now" with per-period dedupe. No cross-company path and no gate bypass.

### Smoke test after deploy
1. As a company ADMIN, open Settings → Automation and press Run now on `auto-generate-invoices` and `rent-due-reminders`. Expect 200 and a summary with `companiesProcessed` 0 or 1.
2. With a tool such as curl, call `POST /api/v1/admin/automation/run/auto-generate-invoices?companyId=<another company>` as an ADMIN. Expect a summary for your own Company only, and no change in the other Company.
3. Run a job as the admin of Company A, then open Settings → Automation as the admin of Company B. B's log table must not show A's run.

---

## S4: `optionalAuth` skipped the blacklist and active-user checks

### What was wrong (verified)
`optionalAuth` (`middlewares/auth.ts`, then lines 254-298) ran `jwt.verify` and loaded the user. It had no blacklist check, no `isDeleted` check and no `isActive` check. A logged-out (revoked) token, or a deactivated or deleted user, was reported by `GET /auth/check` as `authenticated: true` with `userId` and `role`.

### What changed
`src/middlewares/auth.ts:45-103`: a new `verifyTokenAndLoadActiveUser(token)` holds the logic that used to sit inline in `authenticate`: blacklist, `jwt.verify`, user reload (same `select`), not found or deleted, inactive. Both middlewares now call it.
- `authenticate` (`:139-145`) sends the failure exactly as before: same status, same `{ success, error, code }` body, same error handling for JWT errors. The new test pins this.
- `optionalAuth` (`:292`) keeps its optional contract. On any failure, `req.user` stays unset and `next()` is called. It never sends 401 or 403.
  - It still doesn't resolve `companyAccess`, as before. Nothing behind it reads that.

### Every route using `optionalAuth`
Only `GET /api/v1/auth/check` (`routes/authRoutes.ts:99`, handler `checkAuth`, `AuthController.ts:824`). For a revoked, inactive or deleted user it now answers `200 { success: true, authenticated: false, message: "User is not authenticated" }` instead of `authenticated: true`. All other cases are unchanged.

### Red (`c0610dc`, trimmed)
```
✓ optionalAuth > no token: anonymous
✓ optionalAuth > valid token for an active user: authenticated
× optionalAuth > revoked (blacklisted) token: anonymous, not a 401 → expected { id: 'active', …(5) } to be undefined
× optionalAuth > inactive user: anonymous                         → expected { id: 'inactive', …(5) } to be undefined
× optionalAuth > deleted user: anonymous                          → expected { id: 'deleted', …(5) } to be undefined
✓ optionalAuth > invalid token: anonymous
✓ authenticate keeps its responses ... (5 tests: valid, TOKEN_REVOKED, USER_NOT_FOUND, USER_INACTIVE, INVALID_TOKEN)
Tests 3 failed | 8 passed (11)
```
### Green (`7e83d23`)
```
Tests 11 passed (11)
Test Files 60 passed (60) | Tests 695 passed (695)
```

### Behaviour for legitimate users
None. Active users with valid tokens get the same answers from every route.

### Smoke test after deploy
1. Log in. `GET /api/v1/auth/check` with the token returns `authenticated: true`.
2. `POST /api/v1/auth/logout`, then call `/auth/check` again with the old token. It returns `authenticated: false`.
3. Deactivate a test user, then call `/auth/check` with their token. It returns `authenticated: false`.
4. Spot-check an ordinary authenticated screen.

Caveat for step 2: the blacklist is in memory, per process (see Round-2 questions). On a multi-instance deploy the logout and the check must hit the same instance.

---

## S2: `/api/proxy-image` was unauthenticated and matched hosts by substring

### Who calls it, and how this app authenticates server-side
- **Callers:** `components/pdf-html/generatePdf.ts:67`, the browser-side html2canvas PDF builder. It is used by the invoice, receipt, owner-invoice, bill and utility-statement download buttons, and by the utility bill auto-deliver and reminder dialogs. Every one is rendered under `/dashboard/*`, which `proxy.ts` gates by login. The call is a same-origin `fetch`, so cookies are sent.
  - On any non-OK response the caller already falls back to the original `src`. A refused request therefore degrades to "logo may be missing from the PDF", not to an error.
  - `template/pdf.tsx:148` is starter-template code with no importers.
  - No public page, email or backend code calls the proxy. **No unauthenticated legitimate caller was found.**
- **Server-side auth:** two cookies, both set by this Next app on its own host. Neither has a `domain` attribute, so they are host-only.
  - The NextAuth v5 session cookie: an encrypted JWT, checked by `auth()` with `AUTH_SECRET`, `maxAge` 2h.
  - The httpOnly `auth_token` cookie: the backend JWT, set in `AuthOptions.ts:181` with `sameSite: lax`, lifetime 2h plus 30s.
  - `proxy.ts` treats "`auth()` session **and** `auth_token` present" as logged in. The proxy now uses the same test.

### What changed
- `lib/proxy-image-url.ts` (new, pure, no Next imports) holds all the validation, `proxyImageGate`, `checkRedirect` and `isAllowedImageContentType`.
- **Allowed hosts**, each documented in the file:
  - `skynova.dev`, exact. Kept from the old list as the legacy app domain; no code produces URLs on it today.
  - Any subdomain of `digitaloceanspaces.com`, anchored as `hostname.endsWith(".digitaloceanspaces.com")`; the bare domain is not allowed. Uploads are stored at `${DO_SPACES_ENDPOINT}/${DO_SPACES_BUCKET}/key` (sukaan-api `lib/digitalocean-spaces.ts:349`). The endpoint is an env var and may be a region host (default `fra1.…`), a bucket host (`skylink`, `skynova`, `skynova-local` under `.ams3.…`, also in `next.config.ts` remotePatterns) or the CDN host (`bucket.region.cdn.…`).
  - Optional extra exact hosts from the server-only env var `PROXY_IMAGE_ALLOWED_HOSTS` (comma-separated). Not required.
- **Rejected:**
  - non-http(s) schemes
  - URLs with credentials (`user@` or `user:pass@`)
  - IP literals and `localhost`
  - non-default ports
  - invalid URLs: now 400 (previously threw, giving 500)
- `app/api/proxy-image/route.ts`:
  - 401 `{ error: "Authentication required" }` without session plus `auth_token` (`:21-31`).
  - Redirects use `redirect: 'manual'`; each hop is re-validated, at most 3 (`:36-55`).
  - Only `image/*` responses are passed through, otherwise 415. Responses over 20 MB get 413; that is the backend upload limit, `uploadMiddleware.ts:12`.
  - Response headers: `Cache-Control: private, max-age=31536000, immutable` (was `public`, which would let a shared cache serve an authenticated response to anyone), plus `X-Content-Type-Options: nosniff` and a `sandbox` CSP, so an SVG opened directly can't run script on the app origin.

### Red (`f218594`)
The module in that commit reproduces the route's old logic exactly; the route itself is untouched.
```
not ok 10 - allows an extra exact host from PROXY_IMAGE_ALLOWED_HOSTS
not ok 12 - rejects allowed name as a prefix label: https://digitaloceanspaces.com.evil.com/x.png
not ok 13 - rejects allowed name glued to a label: https://evil-digitaloceanspaces.com/x.png
not ok 14 - rejects allowed name inside a rebinding host: http://skynova.dev.127.0.0.1.nip.io/x.png
not ok 15 - rejects the bare suffix itself: https://digitaloceanspaces.com/x.png
not ok 16 - rejects credentials in URL: https://user:pass@skynova.ams3.digitaloceanspaces.com/x.png
not ok 17 - rejects username only: https://user@skynova.ams3.digitaloceanspaces.com/x.png
not ok 24 - rejects non-default port: https://skynova.dev:6379/
not ok 25 - rejects ftp scheme ...      not ok 26 - rejects file scheme ...     not ok 29 - rejects not a URL
not ok 30 - rejects an unauthenticated request (no session, no auth_token)
not ok 31 - rejects a session without the auth_token cookie, and the reverse
not ok 34 - redirects are re-validated: a redirect off the allowlist is refused
not ok 36 - only image content types are served
# tests 36  # pass 21  # fail 15
```
`evil.com/?x=…`, `127.0.0.1`, `169.254.169.254`, `localhost`, `[::1]` and `javascript:` were already rejected by the old code. They are kept as regression cases. All nine legitimate-host cases pass both before and after.

### Green (`7977796`)
```
# tests 36  # pass 36  # fail 0
npx tsc --noEmit → exit 0
```

### Behaviour for legitimate users
Logged-in users downloading PDFs: no change, provided the logo is on a `*.digitaloceanspaces.com` host and stored with an `image/*` content type. Backend uploads set `ContentType: file.mimetype`.

What now behaves differently:
- A logo URL that is not on Spaces is no longer inlined. Before, it was also refused unless its host happened to contain an allowed string; the PDF falls back to the original `src`.
- An object with no or non-image content type, which was previously served as `image/jpeg`, is refused.
- The browser cache is now private.

### Routes affected
`GET /api/proxy-image` (Next app) only.

### Deployment notes
- No env var is required. Set `PROXY_IMAGE_ALLOWED_HOSTS` only if logos are served from a non-Spaces host.
- `AUTH_SECRET` must already be set; `proxy.ts` depends on it today.
- Order: the three branches are independent. Suggested order is S4 (API), S1 (API), S2 (web). Then start the ADR-017 three-working-day bake.
- Rollback: `git revert` the fix commit (or both commits) on the relevant branch and redeploy. No data or schema changes in any fix.

### Smoke test after deploy
1. Logged in as an ADMIN whose Company has a logo: download an invoice PDF and a payment-receipt PDF. The logo must appear.
2. Same as a utility admin, for a utility bill.
3. Logged out (private window): open `/api/proxy-image?url=<a logo URL>`. Expect 401.
4. Logged in: `/api/proxy-image?url=https://digitaloceanspaces.com.evil.com/x.png` returns 403, and `?url=http://169.254.169.254/` returns 403.
5. In browser devtools, check the logo request returns 200 with `image/*`.

---

## Residual risks (not fixed, logged for Phase 1)

| # | Risk | Where | Note |
|---|---|---|---|
| R1 | The `*.digitaloceanspaces.com` wildcard admits **any** DigitalOcean customer's bucket, not just Sukaan's | `lib/proxy-image-url.ts` (`PROXY_IMAGE_ALLOWED_HOST_SUFFIXES`) | Limited by login, `image/*` only, nosniff and a sandbox CSP. Narrow it to exact hosts once the production `DO_SPACES_ENDPOINT` and bucket are known. |
| R2 | When upstream sends no `Content-Length`, the proxy reads the **whole body** before applying the 20 MB check | `app/api/proxy-image/route.ts` (`arrayBuffer()` then `byteLength` check) | Fix: a streaming read that aborts past the cap. |
| R3 | No timeout on the upstream fetch | `app/api/proxy-image/route.ts` | A slow upstream holds a server request open. The browser caller gives up after 3s, but the server fetch keeps going. Fix: `AbortSignal.timeout(...)`. |
| R4 | `skynova.dev` is allowed but apparently unused | `PROXY_IMAGE_ALLOWED_HOSTS` | If the domain lapses and someone else registers it, it becomes an attacker-controlled allowed host. Remove it once confirmed unused. |
| R5 | The proxy's auth test only checks that the `auth_token` cookie is **present**, not that it is valid; the NextAuth session itself is cryptographically verified | `app/api/proxy-image/route.ts:21-26` | This is the same test as the `proxy.ts` dashboard gate. A revoked backend token with a live NextAuth session (up to 2h) still passes. |
| R6 | The S2 route glue (auth wiring, the redirect loop, the 413 and 415 paths) is verified **by reading**, not by an automated test | `app/api/proxy-image/route.ts` | Only the pure checks in `lib/proxy-image-url.ts` are tested; there is no frontend test runner (none added). Cover it in the post-deploy smoke test. |
| R7 | The token blacklist is **in memory, per process** | sukaan-api `lib/token-blacklist.ts` | On more than one instance, a logout revokes the token only on the instance that handled it. Lost on restart. |
| R8 | `jwt.verify` runs with **no blacklist check** | sukaan-api `middlewares/applicationAuth.ts:67` | The file has no importers today (dead code, backend-http #29). It becomes live if revived. |
| R9 | `blacklistAllUserTokens` doesn't revoke anything | sukaan-api `lib/token-blacklist.ts` (`expireUserTokens`) | It sets `expiresAt = now` on the user's existing blacklist entries, which removes them from the blacklist and does not block the user's live tokens. "Log out everywhere on password change or deactivation" is ineffective for tokens. Deactivated users are still stopped by the `isActive` check, which S4 now applies to `optionalAuth` too. |

---

## Round-2 questions (for the human)
1. **S2:** what is production's `DO_SPACES_ENDPOINT` and bucket? If confirmed, the `*.digitaloceanspaces.com` wildcard can be narrowed to exact hosts. The wildcard also admits other DigitalOcean customers' buckets; the risk is limited by login, image-only responses and the sandbox CSP. Is `skynova.dev` still used at all?
2. **S4, adjacent, not fixed:**
   - The token blacklist is **in memory per process** (`lib/token-blacklist.ts`). With more than one instance (`vercel.json` is present), logout revocation only holds on the instance that handled the logout.
   - `blacklistAllUserTokens` → `expireUserTokens` sets `expiresAt = now` on the user's existing blacklist entries. That **removes** them from the blacklist rather than revoking new tokens, so "log out everywhere on password change" doesn't revoke anything.
   - Both are outside S4's scope. Should they be fixed?
3. **S1:** with the scheduler off (O1), is the admin Run-now button how production actually runs invoicing and reminders? If so, S1 doesn't change that, but the bake window should watch these jobs.
4. **S1:** should `membership-expiry` (a platform concern, ADR-027) be removed from the company ADMIN job list entirely and given a platform-staff trigger instead? That is a UI change, so it was not done here.
5. **Pre-existing:** the utility portal's Automation page calls `/api/v1/admin/automation/*`. `api-client` rewrites this to `/api/v1/utility/automation/*`, which doesn't exist, so that page can't list or run jobs today. Unrelated to S1; is that page meant to work?

---

## S6 fix (held)

**HELD: ships with Tier 2 or Phase 1, not in the Tier 1 deploy (decision D3, 2026-11-06).**

- **Repo/branch:** sukaan-api, worktree `C:/dev/sukaan-wt/s6-api`, branch `fix/s6-cancelled-membership`, cut from `main` `bb33179`. Not pushed. `main` untouched.
- **Commits:**
  - `ebed070` test(S6): a CANCELLED membership past its end date must be read-only (red)
  - `3e8a746` fix(S6): a CANCELLED membership becomes read-only once its end date passes
- **Fix:** in `src/utils/company-access.ts` `deriveMembershipStatus`, the `endDate < now -> EXPIRED` check now comes before the `CANCELLED` short-circuit. A cancelled membership keeps access (derives CANCELLED, writable) until its paid period ends. After that it derives EXPIRED and `resolveCompanyAccess` returns read-only `MEMBERSHIP_EXPIRED`, exactly like a lapsed membership. No REVOKED state. Immediate revoke stays `Company.isActive=false`. The diff is 5 insertions and 4 deletions, in one function.
- **Test:** `src/utils/company-access.test.ts` (new, 7 tests). It mocks `@/lib/prisma` and platform settings, and fixes the clock at 2026-11-06. No database is touched. It covers: CANCELLED past its end date (derived + access), CANCELLED before its end date (including inside the expiring-soon window), ACTIVE/EXPIRING_SOON/EXPIRED/no-stored-status unchanged, no membership is writable, and `isActive=false` is read-only whatever the membership.

**Red (at `ebed070`):**
```
× deriveMembershipStatus > derives EXPIRED for a CANCELLED membership whose end date has passed
  → expected 'CANCELLED' to be 'EXPIRED'
× resolveCompanyAccess > makes a Company read-only once its CANCELLED membership's end date has passed
  - "membershipStatus": "EXPIRED", "readOnly": true, "reason": "MEMBERSHIP_EXPIRED",
  + "membershipStatus": "CANCELLED", "readOnly": false,
Tests  2 failed | 5 passed (7)
```

**Green (at `3e8a746`):**
```
✓ src/utils/company-access.test.ts (7 tests)
Tests  7 passed (7)
```

**Suite and typecheck:**
- At red: 60 files, 691 tests, 2 failed (only the two new S6 tests). `tsc --noEmit` exit 0.
- At fix: **60 files passed, 691 tests passed, 0 failed.** `npm run typecheck` (`tsc --noEmit`) exit 0.

**Callers checked:**
- `resolveCompanyAccess` / `resolveCompanyAccessForUser` (`middlewares/auth.ts:127`, `AuthController.ts:309,499,738`). Behaviour changes **only** for a CANCELLED current membership past its end date: it goes from writable to read-only, and `companyAccess.membershipStatus` goes from `CANCELLED` to `EXPIRED`. ADR-018: the response shape is unchanged, and the value changes only for rows the application cannot create (see S6 finding, Q1).
- `MembershipController.getCompaniesBilling` (`MembershipController.ts:77-82`): the global billing list shows `EXPIRED` instead of `CANCELLED` for such rows. Display only.
- `membership.service.getMembershipStatus`, used by `createMembershipPeriod` (no stored status passed, so unaffected) and `refreshMembershipStatuses` (its query excludes CANCELLED and EXPIRED rows, so unaffected).
- `processExpiredMemberships` (`membership.service.ts:159`) does not call the function and still skips CANCELLED rows. So a cancelled-and-lapsed row stays **stored** CANCELLED, while the lock comes from the derived value. Consequence: it gets no `MEMBERSHIP_EXPIRED` audit row, and `autoDisableOnExpiry` does not fire for it. This was left unchanged to keep the fix minimal. Revisit it if a cancel flow is ever built.
- Every other `=== "CANCELLED"` / `not: "CANCELLED"` in `src/` is on Invoice, OwnerInvoice, Bill, Payment, Expense or WaafiPay statuses, not `MembershipStatus`, so it is unaffected. The Frontend has no reads of `membershipStatus` or `MEMBERSHIP_EXPIRED`.

---

## Ported to `aebf690`, the live code (ADR-036, 2026-11-06)

**Same shape [E].** Every file S1 and S4 touch has the same git blob at `aebf690` and `bb33179`:
- `AutomationController.ts`
- `services/jobs/runner.ts`
- `membership-expiry.job.ts`
- `membership.service.ts`
- `middlewares/auth.ts`
- `utils/company-context.ts`
- `lib/token-blacklist.ts`

So the vulnerabilities are identical, and **the fix diffs apply unchanged**. Earlier this file and DEPLOY-PATH said S1's `membership-expiry` part "differs at aebf690". **That was wrong.** The only differences:
- `fake-prisma.ts` doesn't exist there, so each test carries its own small Prisma mock, with the same cases and assertions;
- the registry has no `owner-invoice-overdue` job, which is irrelevant to the fix.

| Branch (`aksitsinc/server-skyproperty`) | Commits | Red → green (re-run by the orchestrator) |
|---|---|---|
| `fix/s1-automation-company-scope-live` | `1ef57d8` test, `5c6f201` fix | 7 failed / 2 passed → **9/9** |
| `fix/s4-optional-auth-blacklist-live` | `790ad61` test, `62bdd59` fix | 3 failed / 8 passed → **11/11** |
| **`release/tier1-live`** (deployable) | `aebf690` + `560e79f` `54729e5` `48a5599` `dd51458` | full suite **159/159** (`aebf690` alone: 139/139); `tsc --noEmit` clean |

**S2** (`aksitsinc/fr-skyproperty`): `fix/s2-proxy-image-live` = `04602d2` + `0ec50d1` (test) + `51bed6d` (fix). Red: 21 passed / 15 failed of 36. Green: 36/36. `tsc` is clean.
- The route is unchanged since `71351d2` (2026-08-17), and the fix applies cleanly to `4b8d2e1` and `71351d2`.
- **Which frontend commit is live is unknown.** No GitHub deploy, deployment or commit status exists; Q1 decides.

**Push safety.** Both repos' only workflow triggers on `push: main` and `workflow_dispatch`. After the pushes, no run started (the latest run is still 2026-10-15). `main` is untouched in both repos.

**Deploy** waits for Q1. The from-outside checks are in `docs/plans/TIER-1-bake-log.md`.
