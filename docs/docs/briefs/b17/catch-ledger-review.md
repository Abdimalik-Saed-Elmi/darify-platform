# Brief 19, CATCH: independent ledger review

**Reviewed:** worktree `C:\dev\sukaan-wt\b16-aa`, branch `spike/b19-catch`, commit `01ee2f5` on `6c32d15`. I only read code. I changed none, started no server or database, did not open `copyData.js` and ran no git command in the main repo.
**Read first:** `CONTEXT.md`, ADR-009, ADR-010, ADR-045, ADR-048. I formed my own view first and read the builder's report (`catch-report.md`) after.

**Verdict: LAND AFTER FIXES** (M1, M2, M3; M4 before the next brief that touches money).

**Is the owner's third condition met?** Met, but only as far as a read can show. Nothing I found lets an escaped rejection leave money half-done while the process carries on. That claim is a snapshot of today's code, and nothing in the build enforces it (M4). A type-aware no-floating-promises / no-misused-promises gate in CI, with an allow-list, would prove it and keep it true.

---

## How I checked (independently of the builder)

Three scripts I wrote, run against the worktree's `src` (the scratchpad holds them; the TypeScript package was read from another worktree):

1. **A type-aware scan using the TypeScript checker, not names.** It lists every expression statement whose type is thenable and is not awaited, plus `void <promise>`, `forEach(async …)` and `map(async …)` outside `Promise.all`. It found 35 sites. The only one that writes money is the background books catch-up (`books-catch-up.service.ts:226`). Every other site is a message-log row, a notification, `lastLogin`, the token-blacklist timer, an audit-middleware row, start-up, scripts, or the catch itself. This matches the builder's group A, with a stronger method: the builder's own report says its scan worked by name and missed promise-returning functions that are not declared `async`.
2. **Async Express handlers and middleware** (Express 4.18 drops their promise) with an `await` outside a `try`, or an `await` or `throw` inside the `catch`. The hits were guards (`requireManagerScope`, `injectUtilityParentCompany`, the scope helpers), the WhatsApp connect `catch` blocks, and services whose callers await them inside a `try` (`finalizeWaafiApprovalOrAlarm`, `finalizeWaafiPayTransaction`, `handleLegacyCallback`, which is now awaited at `WaafiPayWebhookController.ts:239`). None of them writes money before the point where it can escape.
3. **Any `await` after a response has been sent in the same block** (the shape where the client is answered and the work goes on detached). The only hit is a CSV export stream (`AdminCommunicationReportController.ts:275`). There are none on any money path.

I also checked these by hand:
- **`Promise.all`.** A rejecting branch never produces an `unhandledRejection`, because `Promise.all` handles every branch. This commit therefore changes nothing for that shape. All the `Promise.all` sites on money paths are reads.
- **Cron.** It is commented out (`index.ts:362`), and every job runs inside its own try.
- **The socket.io scanner listeners.** They use Redis only and write no money.
- **The WhatsApp listeners.** They write no money.
- **No `new Promise(async …)` anywhere.**
- **No un-awaited `tx.*` call inside a `$transaction` callback** (the typed scan would have caught it).

For each money path the brief named, the rejection is either caught by the handler's own `try` (answered 500, and this commit does not change that) or it does not exist. Those paths are WaafiPay new and legacy, manual payments, levy payments, invoice runs, rent runs, postings and `syncJournalEntry`, catch-up, refunds, payouts, deposits, sales closing, stock and supplier bills, and owner charges. Before this commit and after it, the state is the same.

## Question 2: is crashing ever the safer choice for money?

I found no case.
- **The catch-up's flags.** `BACKGROUND` is cleared in `finally` (`books-catch-up.service.ts:248-250`), and so is `RUNNING` (`:201-203`). The whole body of the detached IIFE sits inside the `try`, so even if `raisePostingFailure` threw (it is documented never to), the flag is still cleared and catch-up keeps running. It can stay stuck only if a step **hangs**, never when one rejects. `LAST_STARTED` is only a minimum-interval clock.
- **Other in-memory state.** I reviewed every module-level `Map` and `Set` in `src`. They are start-up registries (ports, hooks, describers, draw re-posters, ownership observers), caches (the hormuud token, units-of-measure set-up) and job summaries. None is set before an `await` and cleared after it outside a `finally`. There is no in-memory invoice-number generator and no in-memory letting guard.
- **The Prisma client.** No transaction can be left open by a detached rejection, because interactive transactions time out on their own and no detached `tx.*` use exists.

---

## Findings

### M1. Medium. A repeat is counted, and everything that identifies it is thrown away
**Where:** `src/lib/process-fault.ts:172-177`, `:193`, `:377-381`.

**What happens.** The fingerprint is built from the error's kind, name, code, its message with every id and number replaced, and the first stack frame. It ignores the `cause` chain, ids, numbers, and anything after character 300.
- A repeat inside the window does only `open.repeats++; return;`. It writes no log line at all.
- So when the same throw site fails for Company B (or for Invoice 2), 10 seconds after it failed for Company A, nothing of B's failure is recorded anywhere except a "+1" in a summary written up to 60 s later. With no request context (no `AsyncLocalStorage`), the ids in the message are the only clue to which Company or record it was, and they are exactly what is dropped.
- The collapse also reaches faults that really are different:
  - Prisma errors all share Prisma's internal first frame (`@prisma/client/runtime/library.js`).
  - Two failing calls to the same model operation in the same file differ only in the line number in the message, and that is replaced with `<n>`.
  - Errors made in one shared helper (`accountNotFound`, `new CashAndBankRuleError` in `cash-and-bank-posting.service.ts`) share their first frame wherever they were thrown from.
  - A wrapper error over two different causes collapses, because the causes are not in the fingerprint.

**Why it matters.** This is the owner's "hiding nothing", applied to the very case where hiding does damage: one money flow failing for several Companies. The test at `process-fault.test.ts:167` pins the collapse as intended.

**Smallest fix.** Keep collapsing the **alert rows**, but write **one short log line per repeat**: the raw headline (ids kept), the name and code of every link in the chain, and the first frame outside `node_modules`. Bound it, for example to 200 lines per fingerprint per window, then count. Add the names and codes of the cause chain to the fingerprint.

### M2. Medium. Collapsed counts are lost when the process exits
**Where:** `src/lib/process-fault.ts:473-498`; `src/index.ts:371-397`.

**What happens.** Nothing calls `reporter.flush(true)` before the process exits:
- The uncaught-exception path logs, writes the alert row and exits.
- SIGTERM and SIGINT (pm2 restart and deploy) exit too.

The flush timer is `unref`'d, so it does not keep the process alive either. Every repeat and overflow counted in the last window before the exit is never logged and never alerted.

**Scenario.** A storm of rejections, then the uncaught exception it leads to: the moment you most want to know "how many". The count is gone. Every deploy also drops up to 60 s of counts.

**Smallest fix.** Return a `flush` from `installProcessFaultHandlers`, then:
- call `await reporter.flush(true)` before `exit` in the uncaught path, still inside the 3 s bound;
- call it in the SIGTERM and SIGINT handlers before `$disconnect`, inside their `try`.

### M3. Medium (latent). Credentials can be written into the durable alert row
**Where:** `src/lib/process-fault.ts:131-133` (`extra` renders every own property at depth 6), `:236-243` (the whole chain goes into `AuditLog.metadata`).

**What happens.** An axios 1.x `AxiosError` carries `config`, `request` and `response` as its own properties.
- For WaafiPay, `config.data` is the request body, which holds `merchantUid`, `apiUserId` and **`apiKey`**, plus the payer's wallet number (`waafipay.service.ts:131-150`).
- The same is true of the hormuud SMS token call, which sends credentials.
- A Prisma validation error's message includes the query's arguments.

If any of these escapes, it is written in full to the log **and** to a database row that every GLOBAL_ADMIN can read through the API. That row is soft-deletable but never removed.
- Today no axios call on these paths can escape: all are awaited inside a `try`. That is why this is latent.
- The handler exists for the day one does escape.
- "Hiding nothing" means no context is hidden. It does not mean secrets are copied into a second durable store.

**Smallest fix.** In `describeLink`:
- Replace the values of keys matching `/api.?key|secret|password|token|authori[sz]ation|pin|accountNo|card/i` with `<redacted>`, at any depth.
- For an axios error, keep `config.method`, `config.url`, `response.status` and `response.data`, and drop `config.data`, `config.headers` and `request`.
- Add one test that uses an AxiosError-shaped object.

### M4. Medium. The safety argument is a one-off enumeration with no guard
**Where:** `src/lib/process-fault.ts:13-20`.

**What happens.** "Keep serving is safe" holds only because no detached promise writes money without its own catch. The file says the policy "must be read again" if one is ever added. Nothing makes anyone read it again.
- The next `void postSomething(…)`, or an `await` after `res.json`, in a money service will quietly inherit "log and continue".
- Before this commit, the same mistake crashed the process loudly.

**Smallest fix.**
1. Add a CI gate: `@typescript-eslint/no-floating-promises` plus `no-misused-promises` (`checksVoidReturn` for Express handlers), restricted to `src/services/**`, `src/areas/**` and `src/controller/**`, with today's 35 sites listed as allowed. The scan I ran shows this is achievable.
2. Or, cheaper: an architecture test that forbids `void <call>` and unawaited thenables in money areas, with the same allow-list.

### L1. Low. No marker where the chain is cut short
**Where:** `process-fault.ts:150`, `:163`.

The `cause` chain stops at depth 10 and an AggregateError's inner errors at 10, and neither says so. The inner errors' own `cause` chains are not followed. **Fix:** add a link that says "N more not shown".

### L2. Low. An exit with nothing left running can return code 0
**Where:** `process-fault.ts:459-464`, `:488`.

The exit timer is `unref`'d. After an uncaught exception, if the event loop happened to empty before the alert settled, Node would exit with code 0, not 1. pm2 restarts on any code by default, but the code is wrong. **Fix:** set `process.exitCode = 1` first thing in the uncaught path.

### L3. Low. The 21st different fault in a window gets only one line
**Where:** `process-fault.ts:391-396`.

Beyond the 20 different faults reported per window, each further fault is logged as its headline plus its first frame: no chain, no `meta`, no stack. **Fix:** log the full `formatFault` block (the log is not the bounded store); keep only the alert row capped.

### L4. Low. A guard that rejects leaves the request hanging
**Where:** `manager-scope.ts:80-88` (mounted at `Manager.Routes.ts:62`), `utility-parent-company.ts:6`, the WhatsApp connect `catch` blocks. This is the builder's F1.

If one of these rejects, the client gets no answer and waits for a timeout. No money has been written at that point, so this is about availability, and an unknown outcome for the client, not about the ledger. **Fix:** a `try` that answers 500.

### L5. Low. The comment overstates when the catch is installed
**Where:** `src/index.ts:39`.

"Installed here only, before anything else runs" is not accurate. Under CommonJS, every imported module is evaluated before this line runs. The practical effect is nil, because rejections are reported after the first tick. **Fix:** correct the comment.

### Note. Caught partial commits are outside this commit
Some handlers commit and then fail in a later awaited step: `sales.controller.ts:85-88` commits, then the audit write throws and the handler answers 500; `InvoiceController.ts:525-535` creates the Invoice, then posts it. These are caught and answered, not escaped, and this commit neither makes them better nor worse. The 500 can invite a client to retry after the commit has already happened. That belongs to Phase 1's work on financial documents.

---

## The other questions

- **Is the alert really raised?**
  - Yes. `AuditLog.companyId` is optional (`schema.prisma:2896`), and `createAuditLog` passes `undefined` through.
  - There is no `$use` or `$extends` middleware that scopes queries by tenant.
  - The writer re-throws on failure, and the reporter catches it and logs `NOT RECORDED`.
  - A company's own audit screen filters on `companyId` (`AdminAuditController.ts:29-30`, `:94`), so a company can never see the row.
  - The global audit routes sit behind `authorize(GLOBAL_ADMIN)` (`routes/global/index.ts:47`, `:78`).
  - Nothing reaches out to a person; it is a row plus a log line, which is the builder's doubt 2. That is for the owner to rule on.
- **Is anything hidden from the log?** Yes: M1, M2, L1 and L3. The message and the stack are written in full, without truncation.
- **The uncaught-exception path.**
  - The listener is closed first, and there is a single exit, guarded by `exiting`.
  - The 3 s timer gives a bounded exit even if the alert never settles, as long as anything at all is still running, and the Prisma or Mongo socket would be.
  - The process cannot hang forever.
  - The SIGTERM and SIGINT change is correct: `exit(0)` in `finally`, so a requested shutdown always happens.
  - Requests already in flight on kept-alive connections can still run for up to 3 s. That is accepted and declared (the builder's doubt 5), and it is no worse than the crash was.
- **Are the tests honest?** Yes, as far as they go. They drive fake hooks, and two tests read the source and pin a single install in `src/index.ts` and no other listener in `src`. No test loads `src/index.ts`. The golden master wires its ports itself (`scripts/golden-master/scenario.ts:85`) and never installs the handlers.
- **What the tests miss.** No test covers a flush on exit (M2), redaction (M3), or a repeat that carries a different id being logged (M1). The test at `:167` asserts the collapse as a feature.
