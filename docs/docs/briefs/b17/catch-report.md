# Brief 19, builder CATCH: the process-wide catch

**Worktree:** `C:\dev\sukaan-wt\b16-aa`. **Branch:** `spike/b19-catch`, from the landed tip `6c32d15`. Not pushed.

| Commit | What |
|---|---|
| `01ee2f5` | The process-wide catch: the policy file, its tests, the install in `src/index.ts`, the map line |

**Files**
- `src/lib/process-fault.ts` (new): the policy, in one file.
- `src/lib/process-fault.test.ts` (new): 18 tests.
- `src/index.ts`: installs the handlers once; keeps a reference to the HTTP server; the two shutdown handlers now always exit.
- `src/architecture/code-area-map.ts`: one line, the new file is kernel (beside the logger and the audit writer).

**What was run and what was not.** The worktree has no `node_modules`, so Vitest, the architecture test, the full `tsc` and the golden master were **not** run; the orchestrator does those. Two things were run, using the TypeScript package of the main checkout read-only and files in the scratchpad only:
- `process-fault.ts` type-checks clean under the repo's compiler options (`strict`, ES2020, `noImplicitReturns`), with its two imports replaced by stubs.
- The compiled file was driven through the same scenarios as the tests with plain `assert` (the full log, the row, the collapse and its count, the overflow, the failing writer, install once, the exit order), and a **real** leaked rejection on Node 22 was caught with the process still alive. All passed. The Vitest file itself has not been executed.

**Shape copied:** `src/services/books/posting-failure.service.ts` (a fixed tag on the log line plus a durable row; raising never throws; a second tagged line when the row cannot be written).

No schema change. No API response, posting or golden-master file is touched: the golden master does not load `src/index.ts` (`scripts/golden-master/scenario.ts:85` wires the ports itself), so the handlers are not even installed there. Expected delta: none.

---

## 1. The policy, in plain words

It is written once, at the top of `src/lib/process-fault.ts`, and installed once, in `src/index.ts`.

**An unhandled rejection** (a promise failed and nothing was waiting for it):
1. It is logged at the logger's highest level (`logger.error`), in one block that starts with `[PROCESS_FAULT]`: the kind, name, code, message, the full stack, `meta`, every other property the error carries, and the same for each `cause` down the chain (and each inner error of an AggregateError).
2. An alert row is written (section 2).
3. **The process keeps serving.** Section 3 is the reason.

**An uncaught exception** (a synchronous throw outside any promise):
1. The HTTP listener is closed to new connections.
2. It is logged the same way and the alert row is written, waiting at most 3 seconds.
3. **The process exits with code 1.** It does not keep serving: Node's own guidance is that the state is unknown. The supervisor starts a fresh one.

**A storm.** The first occurrence of a fault is always logged in full and alerted. The same fault again within 60 seconds is counted and not written again; when the window ends, one line and one alert row say "REPEATED n more time(s)". "The same fault" means the same kind, name, code, first stack frame and message, with ids and numbers in the message ignored. At most 20 different faults get a full report per window; each one beyond that still gets one log line (never nothing), and the window's summary row carries the number. If no timer ever fired, the count is still reported by the next fault after the window (tested).

**The handler cannot fail.** Every path is inside a try. If the alert cannot be written: `[PROCESS_FAULT] NOT RECORDED (...)` is logged and nothing is thrown. If the logger throws: the console is used. The alert write is awaited inside its own try, so an alert can never raise an alert.

**What is not logged, and said so in every block and row:** the Company, the user and the route. There is **no request context in the codebase** (no `AsyncLocalStorage`; I searched `src`). I did not invent one. The line says `request: not discoverable: ...` rather than leaving a gap. Nothing is redacted; the existing logger redacts nothing either.

### What restarts the process
- **Production: pm2.** `scripts/deploy.sh` ends with `pm2 restart property-server`. There is no pm2 config file in the repo, so the restart-on-exit setting is pm2's default (on). I could not see the server's pm2 settings: **someone should confirm `autorestart` was not turned off** for `property-server`.
- `vercel.json` exists and points at `src/index.ts`, but that file calls `listen` and exports nothing, so it is not a working serverless entry. I treated pm2 as the real supervisor.
- `npm run dev`: `ts-node-dev --respawn` waits for a file change after an exit.
- There is no Dockerfile.

### Entry points
- **The server: `src/index.ts`. The only place the handlers are installed** (two tests pin it from the source: exactly one call, and no other production file listens for either event).
- **Jobs are not a separate process.** `startAutomationScheduler()` is imported by `src/index.ts` and **commented out** (`:362`); nothing starts the cron. Jobs run only through "Run now" (`AutomationController.ts:39`, awaited inside the handler's try).
- **Scripts run by hand** (`src/prisma/seed.ts`, `purge-company-data.ts`, `backfill-is-own-company-utility.ts`, everything in `scripts/`, the golden master): **deliberately not covered.** A script that hits a stray rejection should stop, which is Node's default. Each already ends in `.catch(...)`.
- **Tests:** never load `src/index.ts`, so Vitest's own listener is untouched.

---

## 2. Where the alert appears and who sees it

**The books' alarm row could not be used.** `PostingFailure` (the store behind `[BOOKS_POSTING_FAILED]`) has a required `companyId` (`schema.prisma:3849`), and an escaped rejection has no Company. Making it optional is a schema change. Also, nothing in `src` reads that table back: it is an operator's database query (the model's own comment says so), not a screen.

**What I did instead: an `AuditLog` row with no Company.** `AuditLog` is kernel, its `companyId` is optional, its writer (`src/lib/audit-log-writer.ts`) is kernel, so the kernel file may call it and no cross-area import is added.

| Field | Value |
|---|---|
| `action` | `PROCESS_FAULT` |
| `entityType` | `PROCESS` |
| `entityId` | `UNHANDLED_REJECTION` or `UNCAUGHT_EXCEPTION` |
| `description` | `[PROCESS_FAULT] <kind> <name> (<code>): <message>` |
| `metadata` | `type` (OCCURRENCE or SUMMARY), time, fingerprint, the whole chain (name, message, stack, code, meta, other properties for each link), pid, uptime, Node version, the "request not discoverable" sentence; for a summary, `repeats` or `beyondMaxDistinct` |
| `companyId`, `userId` | absent |

**Who sees it.** Platform staff, on the existing global audit log: `GET /api/v1/global/audit-logs?action=PROCESS_FAULT`, or `/api/v1/global/audit-logs/entity/PROCESS/UNHANDLED_REJECTION`. **A Company's own audit screen never shows it**: `AdminAuditController.ts:30, 94` filters by the caller's `companyId`, and the row has none. That matters because the row holds stack traces.

**What it is not.** It is a row and a log line. Nobody is paged, emailed or messaged: the codebase has no such channel for platform staff, and the books' alarms have none either. Someone has to look, or the log has to be watched for `[PROCESS_FAULT]`. See doubt 2.

---

## 3. Why the process may keep serving after an unhandled rejection

The owner's condition: no money operation that failed half-way may continue silently.

**What an escaped rejection is.** The async function that threw has ended at the line that threw. No later line of that flow runs. So "continues" can only mean one of three things, and I checked each:

1. **The flow's own later steps.** They do not run. What it wrote before is either inside a transaction (rolled back, or committed whole) or a step recorded first and retried (the stored WaafiPay approval with reconcile and poll; the books' catch-up, which finds what is unposted).
2. **A detached money operation that carries on with nobody watching.** There is exactly one in `src` (row A1 below), and it catches everything itself and writes the books' alarm row.
3. **In-memory state left wrong, which a crash would have reset.** I listed every module-level mutable `Map`, `Set` and flag in `src/services`, `src/areas`, `src/controller`, `src/utils`, `src/lib`. The ones a money path depends on are the books catch-up's `RUNNING`, `BACKGROUND` and `LAST_STARTED` (`books-catch-up.service.ts:206-208`). `RUNNING` and `BACKGROUND` are cleared in `finally` blocks (`:201-203`, `:248-250`). `LAST_STARTED` is only a "not more often than" clock. The rest are registries filled at start-up (ports, hooks, describers), caches (`hormuud` token, units-of-measure set-up) and job run summaries. None can be left half-set by a rejection.

**And stopping the process is not the safe choice it looks like.** It rolls back nothing that committed. What it does do is cut every other Company's request wherever it happens to be, including between an Invoice's creation and its posting (`InvoiceController.ts:525-535`). The catch-up repairs that, but it is damage the crash causes, not damage it prevents.

So: **no escaped rejection in `src` today can leave a money operation half-done and continuing.** The process keeps serving. The comment in the policy file says when this stops being true: the day someone adds a dropped promise that writes money without its own catch.

### How the sites were found
`grep` for `void `, `.then(`, `.catch(`, timers and async listeners, plus three small scripts using the TypeScript parser (syntax only, no types), because `grep` cannot see a call that is simply not awaited:
- every statement that calls a function declared `async` anywhere in `src` without `await`, `return` or `void` (275 hits, all but 7 were name collisions such as `router.post` and `res.header`; each of the 7 is in the table);
- every `return f()` of an async function inside a `try` that has a `catch` (the rail fault's exact shape): **one hit, not the fault** (row C8);
- every promise stored in a variable without `await`: 2 real hits, both awaited later (`books-catch-up.service.ts:197`, `CompanyController.ts:251`);
- every async function with `(req, res)` parameters: **685**. **652** have their whole body inside a try/catch. Of the other 33, **16 `await`s in 11 functions** sit outside any try (group C).

**Limit of the method.** It is by name, not by type. It misses a dropped call to a function that returns a promise without being declared `async` or typed `Promise<...>`, and a synchronous throw in a handler before its `try` (for example `req.user!.id` at `utility.helpers.ts:111`). Both end as an unhandled rejection that the new handler reports; neither can write money half-way, for the reason at the top of this section.

### The table

**Count: 44 sites. Money: 1 directly (A1), plus 2 money-adjacent (B10 and C7), all three in a known state.**

**A. Detached calls (27)**

| # | Where | What | Money | Catches inside | If it fails half-way |
|---|---|---|---|---|---|
| A1 | `services/books/books-catch-up.service.ts:226` | background books catch-up and the supplier-utility re-post | **yes** | yes: whole body in try/catch/finally | Each record posts in its own transaction (rolled back or whole). The catch writes the books' alarm row `CATCH_UP_BACKGROUND` with `raisePostingFailure`, which never throws. Unposted records stay waiting and the next sync posts them. **Known state: rollback + alarm + retry.** |
| A2-A12 | `void recordOutboundMessage(...)`: `WhatsAppSettingsController.ts:205, 223`; `automated-message.service.ts:222, 251`; `logged-send.ts:71, 88, 96, 140, 144`; `sms-outbound.service.ts:171, 208` | the message log row | no | yes (whole body) | a log row is missing; an error is logged |
| A13-A16 | `void sendMaintenanceCreatedMessages / UpdatedMessages`: `BuildingMaintenanceController.ts:248, 374`; `MaintenanceCompanyController.ts:259, 378` | staff notifications | no | yes (whole body) | a notification is not sent |
| A17 | `integration/whatsapp-web.service.ts:580` | restore a WhatsApp session | no | `.catch` on the call | logged as a warning |
| A18-A19 | `AuthController.ts:100, 781` | `lastLogin` stamp | no | `.catch` on the call | the stamp is missing |
| A20 | `lib/token-blacklist.ts:22` | hourly clean-up timer | no | `.catch` on the call | logged |
| A21-A25 | `middlewares/audit-middleware.ts:35, 48, 60, 130, 141` | audit rows written from the patched `res.json` (`:130` is the audit row *about* a payment, not the payment) | no | yes: `AuditLogger.log` (`audit-logger.ts:119-153`) | an audit row is missing; the console says so |
| A26 | `index.ts`, `startServer()` | start-up | no | yes: catch, then exit 1 | the process does not start |
| A27 | `areas/platform/entitlements/current-use.ts:77` | `void never;` | no | not a promise (an exhaustiveness check) | nothing |

**B. Async listeners: the emitter drops the promise (11)**

| # | Where | Money | Catches inside | If it fails |
|---|---|---|---|---|
| B1-B2 | `index.ts` SIGTERM, SIGINT | no | **now yes (fixed here)** | see section 4 |
| B3-B5 | `realtime/scanner.ts:52, 74, 110` (pair the till, pair the phone, relay a barcode) | no: a barcode is relayed, no sale is written | **no** | a Redis error rejects. **Until this commit that stopped the whole API.** Now reported. The scan is lost and the cashier scans again. |
| B6 | `realtime/scanner.ts:132` (disconnect) | no | yes | nothing |
| B7 | `whatsapp-web.service.ts:385` (ready) | no | yes | status set to failed |
| B8-B9 | `whatsapp-web.service.ts:404, 412` (auth failure, disconnected) | no | **no** | the hook's database write rejects. **Same crash until now.** The in-memory status is already set before the await; the stored status may lag until the next connect. |
| B10-B11 | `services/jobs/scheduler.ts:20, 36` (cron ticks) | the hourly tick runs `auto-invoice` (**money-adjacent**) | yes: each job in try/catch | **not running: the scheduler is commented out.** If it is switched on, see finding F3. |

**C. Express handlers and middleware: Express 4 drops the handler's promise (16 awaits outside a try, in 11 functions; counted as 6 sites by cause)**

| # | Where | What | Money | If it rejects |
|---|---|---|---|---|
| C1 | `middlewares/utility-parent-company.ts:11` | reads the utility context | no | no answer is sent; the request hangs until the proxy times out |
| C2 | `controller/utility/utility.helpers.ts:114, 152, 171` | two reads and a write of the user's own `utilityCompanyIds` | no | as C1 when reached through C1; otherwise the caller's try answers 500 |
| C3 | `utils/manager-scope.ts:41, 85` (`getManagerScopeOrRespond`, the `requireManagerScope` middleware) | reads the manager's Buildings | no | as C1 |
| C4 | `utils/manager-scope.ts:181, 197, 255`; `utils/property-owner-scope.ts:34` | scope reads (helpers shaped like handlers) | no | their callers await them inside a try: 500 |
| C5 | `WhatsAppSettingsController.ts:125`; `IntegrationSettingsController.ts:398`; `UtilityWhatsAppSettingsController.ts:220, 222` | an await inside the handler's own `catch` | no | as C1 |
| C7 | `controller/public/WaafiPayWebhookController.ts:97, 112` (`handleLegacyCallback`: the row read, the write of the provider's answer) | **money-adjacent** | **Covered since `3786f2f`**: the handler awaits it inside its try and answers 500; the approval is stored before finalize; reconcile and poll retry. Known state. |

**Looked at and not a dropped promise**

| # | Where | Why not |
|---|---|---|
| C8 | `services/owner-invoice/owner-invoice.service.ts:1015`: `return getOwnerInvoicePayment(...)` inside a try | A service, not a handler: its caller awaits it. The `catch` exists only to retry a receipt-number collision in the transaction above; a failed read after the commit must not re-run the payment, and it does not. Correct as written. |
| | `waafi-invoice-payment.service.ts:1620, 1633, 1646`; `deal.service.ts:661`; the `.then(...)` reads in `accounting.service.ts:87-97` | returned or inside `Promise.all`; every caller awaits |
| | `.map(async ...)` in 9 files | each is inside `Promise.all` |

---

## 4. What I fixed
1. **The class itself**: an escaped rejection no longer stops the API for every Company. B3-B5 and B8-B9 were live ways to do that today (one Redis hiccup on a barcode scan).
2. **The shutdown handlers** (`src/index.ts`, SIGTERM and SIGINT). They were `await prisma.$disconnect(); process.exit(0)` with no try. Before this commit a failed disconnect ended the process anyway, through the unhandled rejection. With the catch installed it would have been reported and **the process would have stayed up after being told to stop**. That is a regression my own handler would have caused, so the exit is now in a `finally`. The exit code stays 0, as before on the good path.

No money path needed a fix: none had "nothing" as its answer.

## 5. Found and not fixed

| # | Severity | What |
|---|---|---|
| F1 | **Medium (availability, not money)** | **C1, C3, C5: a request that hangs.** When one of these rejects, no answer is sent. The client waits for the proxy's timeout. The new handler reports it, but cannot answer the request: it does not know which request it was. Fix: a try/catch answering 500 in `injectUtilityParentCompany`, `requireManagerScope`, and the three WhatsApp `catch` blocks. About 1 hour with tests. I left it because it adds a response where there was none, on five routes, and that is a decision about API behaviour (ADR-018), not the catch. |
| F2 | Low | **B3-B5, B8-B9** have no try of their own. They are now safe for the process, but a scanner error is not told to the till (`scanner:error` is emitted for other cases). About 30 minutes. |
| F3 | **Medium, only if the scheduler is switched on** | **The cron ticks log a failed job and write no alarm row** (`scheduler.ts:27`: `logger.error("Cron job ... failed")`). `auto-invoice` creates Invoices. This is a caught failure, not an escaped one, so it is outside the catch; but it is exactly "quietly wrong" in the owner's sense: half the Companies invoiced, a log line, no row. Before `startAutomationScheduler()` is ever uncommented, the tick should raise a durable alert per failed job. Note the same per-Company alarm problem as section 2: a platform-wide run has no single Company. |
| F4 | Low | **No request context.** The alert cannot say which Company or route. Adding one (`AsyncLocalStorage` set in the auth middleware, read here) is about half a day with tests, touches the middleware, and would also let F1 be reported with its route. Not built: the task said not to invent one. |
| F5 | Low | **A platform admin can soft-delete an alert row** (`DELETE /api/v1/global/audit-logs/:id` sets `isDeleted`). The row stays in the database, and the log line is untouched. The books' `PostingFailure` is append-only; this is weaker. |
| F6 | Note | **`PostingFailure` has no reader in `src`.** The books' alarms are seen only by a database query. Not new, but it is the answer to "who sees the books' alarms": nobody, unless they query. |
| F7 | Note | `books-catch-up.service.ts:226` is safe only while its `catch` and `finally` contain nothing that can throw (already noted in the rail report). It is the one detached money operation; a comment there pointing at the policy file would be cheap. I did not touch the books. |

---

## 6. Doubts
1. **The Vitest file has not been run.** The scenarios pass against the compiled policy file with plain asserts, but not through Vitest's module mocks. The likeliest trouble: `vi.mock("@/lib/logger")` must resolve to the same module as the policy file's relative `./logger` import (it should: same file), and the stack-text assertions assume Vitest leaves `error.stack` as Node made it.
2. **Is an audit row an "alert"?** The owner said "raise an alert, not swallow quietly". It is durable, tagged, and on a screen platform staff already have. It does not reach out to anyone. If the owner meant a message to a person, that channel does not exist and is a separate piece of work (an SMS or WhatsApp to a platform number through the existing gateway is about half a day, and needs its own rate guard). I would ask.
3. **The audit log instead of the books' alarm table.** I think it is the right place without a schema change, and it keeps stack traces away from Companies. The alternative is `companyId` optional on `PostingFailure` (a schema change, about 2 hours with the push and tests), which would put every alarm in one table but still on no screen.
4. **pm2's restart-on-exit is assumed**, not read (no config in the repo). If it were off, an uncaught exception would now leave the API down until someone starts it. Before this commit an uncaught exception also ended the process, so this is not new; only the unhandled rejection changed, and it changed towards staying up.
5. **Up to 3 seconds between an uncaught exception and the exit.** The listener is closed first, so no new connection is taken, but requests already in flight on kept-alive connections can still be served by a process whose state is unknown. I chose that over exiting at once because the alert row is the owner's first condition. The number is one constant (`exitAfterMs`).
6. **A top-level throw while the app is still loading** (for example a bad environment variable, if `validateEnvironmentVariables` throws rather than exits) is now an uncaught exception under the handler: it is logged, an audit write is attempted against a database that may not be reachable, and the process exits 1 within 3 seconds. Before, it exited at once with Node's own trace. Same outcome, slightly later, better logged.
7. **The fingerprint ignores ids and numbers in the message.** Two faults that differ only in a number ("limit 5" and "limit 500") collapse into one within a window. The first is logged in full and the count is exact; the second's exact text is not kept. I judged that the right trade for a storm.
8. **Beyond 20 different faults in 60 seconds** each further fault gets one log line, with no bound on the number of lines. The alert store is bounded (at most 20 rows plus summaries per window); the log is bounded per fault, not in total. A storm of faults that are all different is something I would rather see than cap.
9. **Stack traces and Prisma messages go into the audit row.** They can contain record ids and field values from the failed query. Only platform staff can read the row. The logger already prints the same text.
10. **I did not read all of `docs/decisions/` in full.** I read `CONTEXT.md` and ADR-001, 009, 041 and 045 in full, and searched the others for alarms and unhandled errors (the hits were RUN-DECISIONS D-9 and E-5 and the closed-questions rows on the WaafiPay alarms, which is where "reuse `PostingFailure`" comes from). Nothing there rules on a Company-less alarm.

No server or database was started. Nothing was pushed. `main` and `phase-0/boundaries` were not touched. `copyData.js` was not opened. This report is not committed.


---

## After the ledger review

Review: `catch-ledger-review.md`. Verdict LAND AFTER FIXES (M1, M2, M3; M4 if cheap). The orchestrator compiled `01ee2f5` clean and all 18 tests and the architecture tests passed on the first run.

**New commit: `a2d5221`.** Six files: `src/lib/process-fault.ts`, `src/lib/process-fault.test.ts` (now 30 tests), `src/index.ts`, and three new files in `src/architecture/` (M4).

**What was run and what was not.** As before: no `node_modules`, so Vitest, the architecture suite, the full `tsc` and the golden master were not run by me. Run by me, with the main checkout's TypeScript and files in the scratchpad only:
- `process-fault.ts` and the two new non-test architecture files type-check clean under the repo's compiler options (imports stubbed).
- Every scenario in the changed and new tests of `process-fault.test.ts` was driven against the compiled policy file with plain asserts, and passed.
- The new architecture check was run against the real worktree `src`: 41 sites, 32 entries, 0 failures; and each negative probe in its test gave the failure the test expects.

Expected golden-master delta: none (the harness still does not load `src/index.ts`).

### M1: a repeat is never only a "+1"
- **Every repeat now writes one log line of its own**, tagged `[PROCESS_FAULT] REPEAT n`: the time, the raw headline with its ids, the name and code of every link in the cause chain (`A(P2034) <- B <- C(ECONNRESET)`), and the first stack frame in this codebase. The headline is capped at 1,000 characters and the chain at 500, and the line says when it was cut.
- **Only the alert rows are capped; the log never is.** The 21st different fault in a window is now logged as the full block too (the reviewer's L3), with no row. I did not add the reviewer's suggested 200-lines-per-fault bound: the coordinator's instruction was "never the log".
- **The fingerprint no longer merges different faults.** It now includes the names and codes of the whole cause chain, and uses the first frame outside `node_modules` rather than the first frame (Prisma's own first frame is shared by every query). Tested: the same wrapper over two different causes is two rows; two Prisma errors behind the same Prisma frame from two call sites are two rows; the same call site again is a repeat.
- The old test that pinned the silent collapse is rewritten to pin the opposite.

### M2: counts are no longer lost on exit
- **Uncaught exception:** after the fault's own log and row, every open window is closed (`flush(true)`) before `exit(1)`, inside the same 3-second bound.
- **SIGTERM and SIGINT:** both call `await flushProcessFaults()` before `$disconnect`, inside their `try` (a source test pins the order: flush, disconnect, exit in the `finally`). It is bounded by the same 3 seconds and never rejects.
- **Every count is logged before the first summary row is written.** A row that hangs (the database is often why there was a storm) can no longer keep the other counts out of the log. Tested with a writer that never settles.

### M3: credentials. The one deliberate exception to "hiding nothing"
The owner's condition is that the context of a fault is never hidden. A credential is not context, and the alert row is a second durable store that every platform admin can read through the API. So, in the log and in the row alike:
- **By property name, at any depth:** the value is replaced by `<redacted>`; the name stays, so it is visible that something was there. Names, matched anywhere in the property name, any case, with `-` or `_` allowed between words: `apiKey`, `apiUser(Id)`, `merchantUid` / `merchantId`, `secret`, `password` / `passwd`, `passphrase`, `token`, `authorization` / `authorisation`, `cookie`, `credential`, `signature`, `privateKey`, `accountNo` / `accountNumber`, `msisdn`, `cardNo` / `cardNumber`, `cvv`; and a property named exactly `otp`, `pin`, `otpCode` or `pinCode` (too short to match inside other words such as "footprint" or "shipping").
- **In text** (a message, a stack, any rendered string): `name: value` or `name=value` with one of those names loses the value, and `Bearer <token>` / `Basic <token>` lose the token.
- **An axios error:** `config` keeps `method`, `url`, `baseURL`, `timeout`; `response` keeps `status`, `statusText`, `data` (itself redacted by name); `config.data`, `config.headers`, the response headers and the whole `request` object are dropped, and the line says they were dropped.
- The list is in one place (`REDACTED_KEY_PATTERN` and the comment above it in `process-fault.ts`). Tests use an AxiosError shaped like the WaafiPay purchase call and assert that `apiKey`, `merchantUid`, `apiUserId`, the wallet number, the bearer token and a response cookie are in neither the log nor the stored row, while the URL, the status and the provider's answer still are.

### M4: built
It was cheap enough (about an hour), so it is in the commit.
- `src/architecture/detached-promises.ts`: a pure check, same parser as the other architecture checks.
- `src/architecture/known-detached-promises.ts`: today's **41 sites in 32 entries**, each with a basis. Exactly one starts with MONEY (the background books catch-up). Matched by file, kind and callee with a count, not by line.
- `src/architecture/detached-promises.test.ts`: 10 tests. A new site fails the build with a message that points at the policy file; a stale entry fails (the list only shrinks).

**What it sees:** `void f()`; a statement ending in `.catch/.then/.finally`; an `async` function handed to `.on`, `.once`, `.schedule`, `.forEach` or a timer; a bare un-awaited call of a function declared `async` in the file or imported by name; an un-awaited Prisma call on `prisma.` / `tx.` / `db.`.

**What it does not see** (written at the top of the file too): an un-awaited method call such as `auditLogger.logCreate(...)` (the five audit-middleware sites in row A21-A25 are therefore not pinned); a promise-returning function not declared `async`; Express handlers; an `await` after the response was sent. It has no type information. **It is not a substitute for the lint gate**, which stays the complete answer and its own task.

**It found one site my first table missed:** `whatsapp-web.service.ts:465`, `attachClientEvents(...)` called without `await`. Not money; it is declared `async` but awaits nothing, so it cannot reject after its first line. That makes the first report's count 45 sites, still 1 money. (The reviewer's type-aware scan counted 35 by a different rule; the two lists agree on what writes money.)

### The low findings
- **L1 fixed:** where the cause chain or the inner errors are cut (30 links, depth 10), a last link says "at least N more ... NOT shown". An inner error's own causes are now followed.
- **L2 fixed:** `process.exitCode = 1` is set first thing on an uncaught exception.
- **L3 fixed:** see M1.
- **L5 fixed:** the comment in `src/index.ts` no longer says "before anything else runs".
- **L4 not fixed:** the hanging guards (my F1). Still a decision about adding a 500 on five routes.

### Doubts after the fixes
1. **The Vitest files have not been executed**, only their scenarios against the compiled code. The new redaction and repeat tests are long; a typo in an expectation is the likeliest failure.
2. **Redaction by name can be wrong in both directions.** It will redact a harmless value whose name contains "token" (for example `tokenCount`), and it will miss a secret under a name not on the list, or one embedded in free text without a `name:` in front of it. A Prisma validation message that prints query arguments is covered only where the argument's name is on the list. I chose a list that can be read in one line over anything cleverer.
3. **`msisdn` and `accountNo` are redacted, so a payer's wallet number is never in the alert.** That costs some context when chasing one customer's failed payment; the WaafiPay `referenceId` is kept and is the right key for that.
4. **The log is now unbounded under a storm**, by instruction: one line per repeat. At a few hundred rejections a second that is a few hundred lines a second until the cause is fixed. If pm2's log has no rotation on the server, that is worth checking.
5. **The M4 check's `FLOATING` rule is by name.** A local function that shares its name with an imported async one is resolved to the local one, which is right; a re-exported or namespace-imported async function is not followed, so `ns.f()` un-awaited is missed.
6. **The M4 list includes five entries for the catch itself** (`process-fault.ts`). They are real detached promises that cannot reject. Listing them is honest but it means the policy file is on its own allow-list.
7. **SIGTERM now waits up to 3 seconds for the flush before disconnecting.** pm2's default kill timeout is shorter (1.6 s, from memory, not checked on the server). The counts are in the log before any row is written, so what a kill can cost is the summary rows, not the log lines.

No server or database was started. Nothing was pushed. `main` and `phase-0/boundaries` were not touched. `copyData.js` was not opened. This report is not committed.


### After the ledger re-check (`catch-ledger-recheck.md`)

The re-check confirmed M1 to M4 closed and asked for one Medium, N1. The orchestrator compiled `a2d5221` clean and all 193 tests passed on the first run.

**New commit: `a3546e2`.** Four files: `src/lib/process-fault.ts`, `src/lib/process-fault.test.ts` (now 32 tests), `src/architecture/known-detached-promises.ts`, `src/architecture/detached-promises.test.ts`.

**Run by me** (same limits as before, no Vitest): the policy file type-checks clean; every scenario of the changed and new tests passed against the compiled file with plain asserts; the architecture check on the real worktree gives 42 sites, 32 entries, 0 failures.

**N1 fixed: a fault's own log line no longer waits for the alert store.**
- The handler no longer awaits the window flush before logging: `void flush(false).catch(() => undefined)`. `flush` forgets the ended windows and logs their counts before its first `await`, so the state the handler reads next is already right. `flush` never rejects; the `.catch` is only so that it can never become an unhandled rejection itself.
- The branch that handled "the same fault arrived while the summaries were being written" is removed: with nothing awaited there, it could no longer be reached.
- Two tests with a writer that never settles: (1) a window has ended and the same fault comes again: the old window's count and the new fault's full block are both in the log synchronously, and a further occurrence is logged as a repeat of the new window; (2) the limit of different faults is reached: the next fault is logged in full at once.
- This is one more detached call inside the catch itself, so the allow-list entry for `process-fault.ts | VOID | flush` goes from 1 to 2 and the total from 41 to 42. That is the list growing, which its own rule forbids for anything but a reviewed reason; this is the reviewed reason, and the test's comment says so.

**N4 done: a failed payment call keeps its reference and amount.** An axios error's request body is no longer dropped. It is parsed when it is JSON and redacted by name like everything else, so `referenceId`, `invoiceId`, `amount` and `currency` stay, and `apiKey`, `merchantUid`, `apiUserId` and the wallet number do not. A body that is not JSON (the SMS token call's form) stays text and is redacted as text. The headers and the request object are still dropped. It was three lines and a small helper, not one line.

**N6 done: the hourly cron tick is marked MONEY** on the allow-list ("MONEY, NOT RUNNING"), and the test now expects two MONEY entries, one of them running. I did not add the source pin that fails when `startAutomationScheduler()` is uncommented: it is not a one-line change, and it belongs with fixing F3.

**Left listed, not fixed:** N2 (on an uncaught exception the summary lines are written after the occurrence row settles; each repeat already has its own line), N3 (text redaction shapes that are missed, all latent), N5 (a repeat line carries only the head message), N7 (log volume under a storm; confirm `pm2-logrotate` on the server), N8 (what the M4 check cannot see).

**Doubts**
1. **The Vitest files have still not been executed by me.** The N1 tests assert on what is logged synchronously, with no `await` between the call and the assertion. That is the point of the fix, and it holds against the compiled code, but it is also the kind of assertion that would fail under any change in the order of the handler's first lines.
2. **Keeping the request body widens what redaction by name has to get right.** For WaafiPay every secret in the body is on the list. For a future integration whose body carries a secret under an unlisted name (`key`, `pwd`, `jwt`: the re-check's N3), that secret would now be logged and stored, where before the whole body was dropped. The Gemini call's key is in its URL query as `key=`, and the URL was already kept before this change; none of those calls can escape today (all are awaited inside a try). Closing N3's name list would cover this and is small.
3. **The summary row for an ended window and the new fault's row are now written concurrently**, not one after the other. Their order in the audit log can swap; each carries its own time.
