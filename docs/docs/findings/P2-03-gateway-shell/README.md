# P2-03 — the NestJS gateway shell, zero routes moved

**Issue #101 (slice P2-03 of `docs/docs/plans/phase-2/01-buildings-core.md` §3.2, §5 row 3).** A NestJS 11
application now sits in front of the legacy Express app in `apps/api`. Nest registers no route, no
middleware, no global pipe, guard, interceptor or filter, so every request falls through to the Express
app — and every proof below says the answer is the one the Express app gave before, byte for byte.

## Decision (ADR-style)

**Chose: one process, NestFactory with Nest's own Express adapter, and the legacy Express app mounted as a
plain two-argument request handler appended between Nest's routes and Nest's 404/exception handlers**
(`apps/api/src/gateway/create-gateway.ts`, `gateway.module.ts`) — **because** it is the shape the plan
took (§3.2 *"a path NestJS registers wins, everything else falls through unchanged"*, §6.3 *"moving a group
is then one deletion, and nothing is ever live twice"* — ADR-057), and because each alternative breaks a
fall-through that has to stay byte-identical:

| Alternative | Why not |
|---|---|
| `new ExpressAdapter(legacyApp)` (Nest on the legacy app instance) | Nest 11's adapter is written for Express 5 and would register its routes AFTER the legacy app's catch-all 404, so a ported route could never win. |
| `nestApp.use(legacyApp)` before `init()` | Runs before Nest's routes: the legacy app's 404 answers every path, a ported route never wins. |
| `app.use(legacyApp)` as an Express sub-app | Fires the legacy app's `mount` event, which re-parents its request/response/settings prototypes onto the outer Express 5 app's. |
| Nest's default body parser | Consumes the stream before the legacy app's 50 MB parsers and the WaafiPay `rawBody` capture run. `bodyParser: false`. |

**Where the fallback sits.** `NestApplication.init()` (Nest 11.2.12) runs `registerRouter` (every
controller), then `callInitHook` (the module's `onModuleInit`, which appends the fallback), then
`registerRouterHooks` (Nest's 404 and exception handlers). The fallback calls the legacy app WITHOUT `next`,
exactly as `http.createServer(app)` did, so an unanswered request ends in the legacy 404 handler and the
legacy finalhandler, never in Nest's.

**One defect the proofs caught, fixed before anything else was claimed.** Nest's outer Express 5 app sets
the request's prototype to Express 5's request before any middleware; Express 5's `req.query` is a getter.
The legacy Express 4 app runs its `query` middleware BEFORE its own `expressInit`, and that middleware only
parses when `!req.query` — it read Express 5's getter, skipped, and `expressInit` then swapped in Express 4's
prototype, leaving **`req.query` undefined in every legacy handler**. Measured by the read sweep with the fix
withheld: **183 of 453 GET routes answered differently** (`red-control/`, exit 1). The fix,
`handBackAsNodeMadeIt` in `gateway.module.ts`, restores Node's own `IncomingMessage`/`ServerResponse`
prototypes and removes the eight own properties Express 5 added, so the legacy app receives the objects
`http.createServer` would have handed it. With it: **0 of 453** (`green/`, exit 0).

**Areas.** `src/gateway/**` is mapped to **kernel** in `code-area-map.ts`: HTTP machinery with no business
meaning that imports no area — mapped rather than exempted, so the day a file there imports an area's
module the area check fails and that wiring must be declared a composition root on purpose.
`src/legacy-express-app.ts` — the statements `src/index.ts` held, **moved verbatim** (264 of 264 lines,
`move-is-verbatim.json`, exit 0) — mounts every area's routes and is a **composition root** like `index.ts`;
`architecture.test.ts`'s `COMPOSITION_ROOT_CEILING` goes 106 → 107 in the same commit, with the reason.

**Versions added (pnpm, lockfile committed):** `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`
**11.2.12** (its own `express` **5.2.1**; the legacy app stays on `express` **4.22.3**), `reflect-metadata`
**0.2.2**, `rxjs` **7.8.2**. Node 22.13.0, TypeScript 5.9.3 (`experimentalDecorators` and
`emitDecoratorMetadata` were already on); constructor injection uses explicit tokens, so nothing depends on
decorator metadata (vitest's esbuild does not emit it).

## The proofs

Each verdict below is taken from a JSON report's own field or a command's exit code, never from human output.

### 1. All 452 reads still pass through the gateway

**(a) Every GET registration, byte-compared, in the suite:** `apps/api/src/gateway/gateway-read-sweep.test.ts`.
It lists every GET registration of the legacy app from its own router (**453**, and it asserts the coverage
gate's **452** reads from `scripts/m2/route-inventory.json` are all among them). Each one goes to BEFORE
(`http.createServer(app)`, which is `src/index.ts` before P2-03) and to AFTER (the gateway in front of a
second instance from the same factory), each from a freshly and identically seeded in-memory database, as the
user its mount serves. Status, status message, every raw header in wire order (only `Date` masked) and the
body bytes must match. **`green/`: 453 compared, 0 differing, vitest JSON `success: true`, exit 0.**
**`red-control/`: with the hand-back fix withheld, 183 of 453 differ, exit 1.** So the sweep can fail, and
it did fail on a real defect.

**(b) The real A/B comparator lanes, run through the gateway**, each from nothing on P2-03's own resources
(mongod 27931, harness 4931/4932, PostgreSQL `p203_<lane>_pg`, a fresh dbpath. The shared fixture on
27017 was only READ, by the lane's copy step). Each harness's boot line, read from its `http.Server`,
says the request handler **is the NestJS gateway**. `lanes/<lane>/p203-verdicts.txt` holds that line,
each run's verdict, the cleanup and the ports freed afterwards. The reports are the lane's own JSON. They are
committed beside this README, e.g. `lanes/core-admin/round1-comparator-report-run1.json`,
`lanes/core-manager/round1-comparator-report-run1.json`, `lanes/auth-audit/round1-comparator-report-run1.json`,
`lanes/global-platform/round1-comparator-report-run1.json` and
`lanes/owner-tenant-financials/round1-comparator-report-run1.json` (each lane's second report sits next to it: `round1-comparator-report-run2.json`, or for core-admin, whose reads write and so get one pass per build, `round2-comparator-report-run1.json`).
The "453 compared" of (a) is the gateway sweep's own count (`green/sweep.json`, field `routes`), backed by that
committed report; it is not an A/B comparator coverage figure.

| lane | mounts reached | distinct routes | runs | verdict |
|---|---|---|---|---|
| m2-core-admin | admin, global | 34 | 2 from-nothing builds × 1 (its reads write, so it allows one pass per build) | PASS, PASS (511 comparisons each) |
| m2-core-manager | manager, property-owner, utility | 27 | 2 | PASS, PASS (400 each) |
| m2-auth-audit | auth, admin, global | 11 | 2 | PASS, PASS (159 each) |
| m2-global-platform | global, admin, manager, tenant, property-owner | 25 | 2 | PASS, PASS (71 each) |
| m2-owner-tenant-financials | tenant, property-owner, manager | 11 | 2 | PASS, PASS (124 each) |

That makes **108 distinct read routes across all seven `/api/v1` mounts, in 10 comparator runs, all PASS**.
**Why that is enough:** the gateway's only effect on a request is per-request and independent of the route.
It is one middleware that hands the request to the legacy app. So what it could get wrong is per-mount
behaviour (each mount's own auth, role and scope chain), per-request-shape behaviour (query parsing, which
broke) and per-database behaviour. The five lanes cover every mount on both databases. Part (a) covers
every one of the 453 routes for byte identity. The coverage gate itself (`node scripts/coverage-across-refs.mjs`,
run in a fresh single-branch clone of this branch, see the PR) counts committed PASS reports and stays at
**452**.

Driver: `as-run/run-lane-through-gateway.sh <lane> <out> <piddir> <build-steps> <compare-steps> [rounds]`.
It calls each lane's own committed `retake-<lane>.sh` for every step except `stop`. That step kills
whatever holds a port. Instead, each process the driver starts (mongod, two harnesses) is recorded by PID
the moment it listens on a port that was asserted free beforehand, and only those PIDs are stopped.
Two drivers hard-code their resources, so they ran from as-run copies with only the resource lines changed
(`as-run/as-run-retake-*.sh`). The lanes ran at `aee291e3`. The branch was then rebased onto `11cb6564`
(#98, books service only), and the gateway suites were re-run there.

### 2. The WaafiPay raw body and the 50 MB limit (`gateway-fall-through.test.ts`)
- A signed webhook body whose whitespace, key order and `\u` escapes `JSON.stringify` would not
  reproduce: on both arms the **real** `verifyWaafiPayWebhookSignature` returns `{ ok: true }`, and
  `req.rawBody` is a Buffer whose sha256 and length equal the bytes sent. A wrong secret gives `invalid webhook
  signature` on both. The raw answers are byte-identical.
- A **5 MB** signed JSON body passes whole (signature ok, sha256 equal). A **2 MB** urlencoded body gets past
  the parser. A **51 MB** body is refused identically on both arms.

### 3. Multipart upload
`POST /api/v1/admin/buildings/upload/:buildingId/image` runs through the real admin chain, multer and
`validateUploadedFileContent`. The bytes handed to storage (`uploadFile`) have the **same sha256 and size as
the file sent, on both arms**, and the answers are byte-identical.

### 4. The Express chain is untouched, and so is the error handler
Byte-identical on both arms, in `gateway-fall-through.test.ts` (12 of 12 pass):
- the 404 handler with its CORS headers
- two **401s from the real `authenticate`** (NO_TOKEN, INVALID_TOKEN)
- the admin router's `authorize` 403
- a CORS preflight, and a blocked origin
- an admin 200 read and `/health`
- a write (`POST /admin/facilities`, same answer, same rows)
- the rate limiter's **429**, on the same request number on both arms

A bare Express 4 probe app also shows that its handler sees the same own keys, the Express 4 prototypes and
`qs`-extended query parsing (`filter[status]=ACTIVE`, repeated keys).

**The production entrypoint, before and after:** `as-run/boot-compare.mjs` boots the **real `src/index.ts`**
twice, as separate processes. One runs from a worktree at `origin/main` 11cb6564, the other from this
branch. Both use PostgreSQL with an empty baseline schema, NODE_ENV=test, and no Redis. It then sends 11
requests and compares the raw answers. Those requests are two 404s, five 401s (admin, admin with a bad
token and a query string, manager, tenant, global), the CORS preflight, the CORS refusal, a malformed JSON
body (the error path) and a real controller (login, unknown user). Result:
**`boot-compare.json` verdict IDENTICAL, 11 of 11, exit 0.** It masks `Date` and `RateLimit-Reset` only.
`RateLimit-Reset` is the number of seconds left in each process's own window: the first run measured 899 vs 900
because the processes booted a second apart. The mask still requires an integer from 0 to 900.
The compiled entrypoint (`npm run build`, then `node dist/index.js`) also boots and answers the legacy 404.

### 5. Suites, tsc, architecture
`npx prisma generate` was run for both schemas. `tsc --noEmit` on apps/api: exit 0. The scripts typecheck
(`scripts/tsconfig.scripts.json`) shows the same 21 pre-existing errors in the same 9 files as main, and none
new. The architecture suite has 13 files and 193 tests, all passing. The full suite (`scripts/suite-shards.js --no-mongo`) and the
business-day zones are in the PR body. The Mongo-backed suites (`*.mongo.test.ts`) were declared out with
`--no-mongo` because they write to a MongoDB and only localhost:27017 was available, which is read-only for
this work. They exercise database code that the gateway does not touch.

### 6. What goes through the gateway, and what does not
- **Through it:** `src/index.ts` (production, `node dist/index.js` and `npm run dev`) and
  `scripts/postgres-boot/serve-aggregate.ts`, which is the harness every A/B lane
  boots.
- **Not through it, by design:** in-process test suites that mount a router on their own bare Express app
  (the characterisation suites, the golden master's controller calls). They never went through
  `src/index.ts` either. The gateway suites above are the ones that compare both arms.
  `scripts/m2/route-inventory.ts` and `sweep-whole-row-routes.ts` enumerate routers and do not serve. Their
  mount cross-check now reads `src/legacy-express-app.ts`, and it dies if that file holds no mount.
- **Socket.io** attaches to the same `http.Server` as before. Upgrade requests never reach an Express handler,
  either before or after the change.

## What #101 still needs
**P2-02's write scenario through the gateway.** P2-02 (#100, the write comparator on `POST /facilities`) is
not merged, so its scenario does not exist yet. What this slice shows in its place is `POST /admin/facilities`
through the gateway: the answer and the resulting rows are byte-identical to the bare app's. The P2-02
comparator should be run through the gateway, using this harness, once #100 lands.
