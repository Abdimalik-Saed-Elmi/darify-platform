# Brief 19, CATCH: ledger re-check of the fixes (`a2d5221`)

**Reviewed:** worktree `C:\dev\sukaan-wt\b16-aa`, branch `spike/b19-catch`, commit `a2d5221` on `01ee2f5`. This was a read-only check. No code was changed, and no server, database or test suite was run.

**Read first:** `CONTEXT.md`, ADR-009, ADR-010, ADR-041, ADR-045, ADR-048, the first review (`catch-ledger-review.md`) and the builder's "After the ledger review".

**What was run:** a Node probe of the redaction regexes, copied verbatim from `process-fault.ts:128-131`, against adversarial strings. It lives in the scratchpad (`rx2.js`). Nothing else was executed.

**Verdict: LAND AFTER FIXES.** One Medium, N1, which is a one-line fix. Everything else is Low or a recommendation.

---

## Are M1 to M4 closed?

### M1: closed, with one Low residual (N5)

Every repeat now writes its own line: `formatRepeat`, `process-fault.ts:350-352`, called at `:516` and `:525`. The line carries:
- the raw head message with its ids;
- the chain's names and codes;
- the first frame in this codebase.

The fingerprint no longer merges distinct faults:
- it takes in the whole chain's names and codes (`:313`);
- it uses the first own frame, not Prisma's (`:298`).

Can Company A's fault be told from Company B's? Yes, whenever the ids are in the head message. In today's code that is where they are:
- the money error classes (`JournalRuleError`, `LevyPaymentError`, `LevyRunIncompleteError`, `AssocReconciliationMismatch`) carry ids only in `message`;
- nothing in `src` outside the catch wraps an error with `cause:`.

The residual is N5.

### M2: closed for SIGTERM and SIGINT; two gaps remain (N1 Medium, N2 Low)

`flush` logs every count synchronously, before its first `await` (`:480-490`). `boundedFlush` (`:626-634`) is capped at `exitAfterMs`, and its timer is unref'd. When nothing is open it resolves at once, so a normal deploy is not delayed.

### M3: closed for the shape that matters today

The axios shape is handled (`:216-224`). Key redaction works at any depth, through arrays and nested objects. Odd casing of header names (`X-API-KEY`, `x_api_key`, `X-goog-api-key`) is covered. A key in a URL query is covered (`?apiKey=` becomes `<redacted>`, tested). Prisma `meta` goes through `render`, and so through `redact`. A secret echoed in `response.data` is redacted by name. The fields that matter for a money fault all survive, as the probe confirmed: `amount`, `referenceId`, `companyId` and `invoiceId`. Text-level leaks remain, all latent: N3. One thing is over-redacted: N4.

### M4: built and honest; its blind spots are declared (N6, N8)

- **The count is right.** The entries sum to 41 sites in 32 entries.
- **Exactly one entry is marked MONEY,** the books catch-up. That is right for what runs today: `books-catch-up.service.ts:226-249` has its whole body in try/catch/finally, raises the alarm row and clears the flag in `finally`.
- **Spot-checks, all true as stated:**
  - `recordOutboundMessage`: the whole body is in try/catch (`outbound-message-record.ts:22-40`).
  - AuthController `prisma.user.update(...).catch` (`:781-784`).
  - WhatsApp `auth_failure` and `disconnected` have no catch of their own (`whatsapp-web.service.ts:404-420`).
  - `scanner:barcode` has no catch, and writes Redis and an emit only (`scanner.ts:110-130`).
  - Both cron callbacks are as described (`scheduler.ts:20-51`).

---

## Findings

### N1. Medium. A fault's own log line waits behind the alert store

**Where:** `src/lib/process-fault.ts:520`, before `:533` and `:540`.

**Scenario.**
1. Fingerprint F's window has expired, or 20 different faults are already open.
2. F occurs again. The handler runs `await flush(false)`.
3. `flush` awaits each summary row in turn (`:492`).
4. The database is slow or down, which is the usual cause of a storm. Each `AuditLog.create` then waits until Mongo's server-selection timeout (about 30 s by default) or longer.
5. During that time the new occurrence of F has **no log line at all**.
6. An uncaught exception (3 s), a SIGTERM or a pm2 kill in that time loses it outright. `flushProcessFaults` cannot help, because the fault never entered a window.

This breaks "log loudly, hiding nothing": whether a fault is logged depends on whether the alert store is healthy. M2's own rule, "every count is logged before the first row is written", is broken here for the fault itself.

**Smallest fix.** At `:520`, change `await flush(false)` to `void flush(false)`. The synchronous part of `flush` has already closed the ended windows and logged their counts before its first `await`, so the rest of the handler sees the right state. `flush` never rejects. Add a test: a writer that never settles, an expired window, then the same fault again. The fault's full block must be in the log.

### N2. Low. Uncaught path: the summaries are logged only after the occurrence row settles

**Where:** `process-fault.ts:675-678`.

`flush(true)` is chained after `reporter.uncaughtException`, which awaits the occurrence row. If that row hangs, the 3 s exit timer fires before `flush` runs, and the "REPEATED n" summary lines never reach the log.

This is mitigated: each repeat already has its own numbered `REPEAT n` line, so the count can be rebuilt from the log. No test covers a storm followed by a hanging uncaught row.

**Fix:** call `reporter.flush(true)` first (its counts are logged synchronously), then await both.

### N3. Low (latent). Text redaction misses these shapes

These were probed against the real regexes. Each of these strings came through unredacted:
- A nested value: `resetToken: { set: "SEC" }`. Only the `{` is redacted.
- A scheme other than Bearer or Basic: `Authorization: Token SEC`. The value is the scheme word, so the token itself survives.
- Escaped JSON: `{\"apiKey\":\"SEC\"}`.
- A value with spaces: `password: my long SEC`. Only `my` is redacted.
- The second cookie pair: `cookie: sid=SEC6; other=SEC7`.
- Names not on the list: `key=`, `pass=`, `jwt=`, `x-access-key:`, `accessKey`, `pwd`.

No escaping path carries any of these today. Every external call (WaafiPay axios, Gemini axios, Hormuud and WhatsApp `fetch`) is awaited inside a `try`. Their bodies and headers are dropped by the axios rule, and `fetch` errors carry no request.

**Fix, when convenient:**
- add `key`, `pass`, `pwd`, `jwt` and `access[-_]?key` as exact or suffix key names;
- redact any `Authorization:` value up to the end of the line.

### N4. Low (latent). For a WaafiPay fault, the axios rule drops the money context with the secrets

**Where:** `:221`.

Dropping `config.data` also drops `transactionInfo`: `referenceId`, `invoiceId`, `amount` and `currency` (`waafipay.service.ts:131-150`). This is exactly what an engineer needs for a failed payment. Key redaction already covers every secret in that body (`apiKey`, `merchantUid`, `apiUserId`, `accountNo`).

**Fix:** render `config.data` through `redact`, after `JSON.parse` when it is a string, instead of dropping it. Keep dropping the headers.

**Over-redaction, minor:**
- the substring `secret` also matches keys such as `secretaryPersonId`;
- `account[-_]?no` matches `accountNotes` and `accountNotFound: <id>`;
- prose such as `Invalid token: expected 3 parts` loses the word `expected`.

None of these is a money identifier.

### N5. Low. A repeat line carries only the head message

**Where:** `:350-352`.

The messages of causes and inner errors, `meta` and the extra properties are not on the repeat line. Today that costs nothing: there are no `cause` wrappers in `src`, and the ids are in the head message. The first wrapper that puts an id only in its cause will make B's repeat indistinguishable from A's.

**Fix:** append each link's message (redacted, capped), plus any extra key that ends in `Id`.

### N6. Low. M4: the hourly cron tick writes money, but is not marked MONEY, and switching it on trips nothing

**Where:**
- `known-detached-promises.ts:58`;
- `index.ts:364`, where the call is commented out;
- `scheduler.ts:11`, where `startAutomationScheduler` is not `async`, so uncommenting adds no detected site.

The basis is honest ("money-adjacent, NOT RUNNING", F3). But F3 says "fix before the scheduler is switched on", and nothing enforces that. Its job failures are logged with no alarm row, so they are swallowed quietly.

**Fix:**
- prefix that basis with `MONEY`, and amend "exactly one" to "exactly one running";
- add a source pin that fails if `startAutomationScheduler()` is uncommented while F3 is open.

### N7. Recommendation (not required). An unbounded log under a storm

Each repeat line is at most about 1.6 KB. At 100 rejections a second that is roughly 13 GB a day. pm2 does not rotate logs unless `pm2-logrotate` is installed. If the log disk is Mongo's disk, a full disk stops every money write in every Company, which is worse than the fault.

There is also a CPU cost. Every repeat still runs the full `describeFault`/`render` (`inspect` at depth 8, 30 links) only to build a single line. Console writes to a pipe are synchronous on Linux, so a slow pm2 daemon blocks the event loop.

The realistic rate is bounded by the request rate, so this is not a present risk. Recommended:
1. confirm `pm2-logrotate`, or a separate log volume, on the server;
2. optionally, after N repeats per fingerprint per window (for example 1,000), log every 100th, keeping the exact count in the summary.

Option 2 departs from "never cap the log" and is the owner's call.

### N8. Note. What M4 misses (beyond what the builder declares)

- Money calls through ports and objects are method calls, and they are invisible: `provider.beforeCatchUp(...)` and `port.post(...)`.
- Barrel re-exports are not followed. Examples are `outbound-message.service.ts:43` (`recordOutboundMessage`) and `account-ledger.service.ts:6` (`ensureDocumentNumberCounter`). An un-awaited bare call of a name imported through such a barrel is missed.
- Also missed:
  - non-`async` arrows handed to timers (`setTimeout(() => post())`);
  - `.map(async ...)` that is not inside `Promise.all`;
  - `.addListener` and `.prependListener`;
  - Prisma under other names (`this.prisma`, `client`).

The books and module money services are mostly named exported `async` functions, so the likeliest slip, `postX(...)` without `await`, is caught. The type-aware lint gate remains the complete answer.

---

## SIGTERM: what if pm2 kills sooner than 3 s?

It is safe.
- The logger is `console` (`src/lib/logger.ts`). stdout and stderr to pm2's pipe are synchronous on Linux.
- The counts are written before the first `await` in `flush`.
- A kill at pm2's default `kill_timeout`, which is 1.6 s per pm2's documentation and was not checked on the server, therefore loses only the summary rows.
- `$disconnect` being skipped is harmless.

The one exception is N1: a fault stuck at `:520` has not been logged yet.

## Anything else new

Nothing beyond N1 to N6.
- The exit code is now 1 on the uncaught path (`:660`).
- Where the cause chain is cut, a marker says so (`:272-281`).
- The 21st and later faults are logged in full (`:533`).

All three are correct.

---

## Confirmation of a3546e2

**Verdict: LAND.** N1, N4 and N6 are closed. One recommendation and one note remain, neither blocking.

1. **N1 is closed.** `process-fault.ts` now runs `void flush(false).catch(() => undefined)`.
   - **A new fault is logged without waiting on the alert store.** Between `describeFault` and `log(formatFault(d))` there is no `await`. `flush` forgets the ended windows and logs their counts before its first `await`, so the state the handler sees is already right.
   - **The removed "same fault arrived while the summaries were being written" branch was reachable only because of the old `await`.** A second handler could open the window during it. With no `await` there is no interleaving, so the branch is truly unreachable now.
   - **Nothing is double-counted.** A count is logged once, by the `flush` that deletes its window.
   - **One count can still be lost, only in theory.** The handler and `flush` each call `now()`. If the wall clock stepped backwards between those two calls, microseconds apart, `flush` would keep the expired window and `windows.set` would overwrite it, losing its repeats. This is a note, not a blocker. If wanted, delete the expired `open` entry explicitly, or pass `at` into `flush`.
   - **The two new tests pin it,** with the store down, both for a window that has ended and for the limit on different faults.
2. **N4 as built is safe to land today.**
   - **The only axios callers are `waafipay.service.ts` and `Gemini.service.ts`.** Every secret in the four WaafiPay bodies (`:136`, `:172`, `:230`, `:346`) sits under a listed name: `merchantUid`, `apiUserId`, `apiKey` and `payerInfo.accountNo`.
   - **The Gemini key is in a header,** and headers are still dropped.
   - **Hormuud's password body goes through `fetch`,** so it never reaches this code.
   - **The risk is the next caller.** A deny-list fails open on a new name (N3: `key`, `pwd`, `jwt`, `access_key`). Two more costs of keeping the whole body:
     - the Gemini prompt text, which comes from user content via the chat, goes up to 10,000 characters into a row every platform admin can read;
     - a non-JSON body is only text-redacted.
   - **Recommended before any further axios caller is added (not required now):** keep an allow-list from the body instead of the deny-list. Keep only keys matching `/(^|[a-z])(id|reference(id)?|amount|currency|servicename|requestid|timestamp|description)$/i`, at any depth, and drop a non-JSON body.
3. **N6 is closed.** The cron entry is now marked `MONEY, NOT RUNNING`, and F3 is restated with `startAutomationScheduler`. The header now says two MONEY entries, one running. The `flush` VOID count of 2 matches the new `void flush(false)` site, so there are 42 sites in 32 entries. Still not enforced: nothing fails the build if the scheduler call in `index.ts` is uncommented. That remains a recommendation.
4. **Nothing else is new.**
