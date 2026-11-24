# Phase 4 — give the silent failures a voice

Your plan's words: *"Ruling B gave the alarm store two readers. Now give the things that fail
quietly a writer."* Three items. **This page is the survey, measured from the code on 15 November
2026, before anything is built** — because one of the three turns out to be smaller than the note
said, and one turns out to be bigger.

---

## Item 1 — the requests that hang. **Four live places, not five**

A rejected promise inside an Express 4 handler is **not** turned into a reply: Express 4 does not
follow a promise, and this codebase installs no error middleware. The request gets no answer and
the client waits for the proxy's timeout. The process-wide catch logs it and writes the platform
alarm, but it cannot answer the request: it does not know which request it was.

I scanned every `req`/`res` function in `src` for an `await` that no `try` covers, and for an
`await` **inside a catch block** (where a second failure has nothing left to catch it). The result:

| Where | What awaits unprotected | Routes affected today |
|---|---|---|
| `src/utils/manager-scope.ts:85` — `requireManagerScope` | `getManagerScopeOrRespond` | **41** — it is mounted router-wide at `src/routes/manager/Manager.Routes.ts:62`, so every manager route |
| `src/controller/admin/setting/WhatsAppSettingsController.ts:125` | `resolveWhatsAppConnectAfterError`, **inside the catch** | 1 (a company's WhatsApp connect) |
| `src/controller/global/settings/IntegrationSettingsController.ts:398` | the same call, inside the catch | 1 (the platform's) |
| `src/controller/utility/setting/UtilityWhatsAppSettingsController.ts:220` | the same call, inside the catch | 1 (a utility's) |
| ~~`src/middlewares/utility-parent-company.ts:11` — `injectUtilityParentCompany`~~ | `resolveUtilityContext` | **0 — it is mounted nowhere.** |

**The correction to my own earlier note.** I told you "five places". The fifth,
`injectUtilityParentCompany`, is **dead middleware**: the only mention of it outside its own file
is the architecture map. It cannot hang a request today because no route runs it. I will still give
it the try (it is three lines, and an unmounted middleware is one route away from being live), but
it is listed as what it is.

The rest of what the scan turned up is **not** a hang, and I am saying so rather than padding the
list: the awaits in `manager-scope.ts:41/181/197/255`, `property-owner-scope.ts:34`,
`utility.helpers.ts:114` and `BuildingAttachmentController.ts:60` are helpers called from handlers
that have their own `try`; `building-attachment.controller.ts:217` awaits `raisePostingFailure`,
which never throws by construction; `PasswordResetOtp.Controller.ts:211` has a `.catch` attached.

**What I will build:** each of the four (and the dead fifth) gets a `try` that **answers** —
a readable refusal, not a crash — and, because catching it means the process-wide catch will no
longer see it, each one **raises the alarm itself**. Catching an error without raising it would make
the system quieter, which is the opposite of this phase.

## Item 2 — the scheduled jobs. **The alarm is missing, and so is the scheduler**

`src/services/jobs/scheduler.ts:27` is the hourly tick:

```ts
try { await executeJob(name); }
catch (e) { logger.error(`Cron job ${name} failed`, e); }
```

A log line, and nothing durable. `auto-invoice` is one of those jobs: it **creates invoices**. Half
the companies invoiced, a line in a log file, no row anywhere a person can see — that is exactly
"quietly wrong" in your sense.

**And the bigger fact, which belongs in the open:** `startAutomationScheduler()` is **commented
out** at `src/index.ts:364`. **No job runs on a timer today.** Jobs run only when a person presses
"Run now" (`AutomationController`), and that path is awaited inside a handler that answers. So the
missing alarm is a latent fault, not a live one — but it must be in place **before** that line is
ever uncommented, which is why it is in this phase and not after it.

**What I will build:** the tick raises a durable alarm per failed job. One wrinkle, and it is a real
one: the platform-wide tick has **no single company**, while `PostingFailure` — the company alarm —
requires a `companyId`. A platform-wide run's failure therefore goes to the **platform** alarm
(the `PROCESS_FAULT` audit row, the store ruling B gave the platform screen), and a failure inside a
run that is scoped to one company goes to **that company's** `PostingFailure`. No company is
invented for a platform run, and no company is shown another company's failure.

**Uncommenting the scheduler is not mine to do.** Switching it on starts automatic invoicing on a
timer against whatever data exists. That is your decision, and it is also one of the first-real-data
gates. I will build the alarm and leave the line commented.

## Item 3 — the two refusals that answer `500`

| Where | What it refuses | What the client reads today |
|---|---|---|
| `src/controller/global/user/UserController.ts:328-335` | deleting a login that has ever uploaded a document | `500 "Failed to delete user"` |
| `src/controller/global/company/CompanyController.ts:581-586` | deleting a company that still has a building, unit type, unit, ownership, facility **or document** | `500 "Failed to delete company"` |

Both are deliberate refusals: a person tried to remove something that other records still point at.
Both were written to keep the *exact* status and body of the Prisma error they replaced (ADR-018,
"the response shape does not change without a ruling"), which is why a refusal reads as a crash.
Your phase 4 note settles it: *"A refusal is an answer, not a crash."*

**What I will build:** both answer **409** with a sentence that names what is in the way (and, for
the company, which kind of record and how many). Both have live-Mongo tests pinning the 500
(`user-delete.mongo.test.ts`, `company-delete.mongo.test.ts`); those tests change with the code, in
the same commit, so the pin moves deliberately rather than quietly.

---

## Cost, measured against the work already done

| Item | Estimate | Basis |
|---|---|---|
| Item 1, five `try` blocks + five alarm raises + tests | ~1.5 hours | the shape is the one `raisePostingFailure` already uses in six places |
| Item 2, the tick's alarm + tests | ~1 hour | one file, two branches (platform / one company) |
| Item 3, two statuses and their two Mongo tests | ~1 hour | the refusal text is new; the tests exist and are short |
| The gate after it (suites + live Mongo + golden master) | **~35 minutes, measured** | the last four landings on this branch |

No screen changes, no schema change, no money path touched.

---

# What was built

Three new files, twelve files edited, no schema change, no screen change, and no money path
touched. The API commit is on `spike/b19-int`.

## The two new writers

**`src/lib/request-fault.ts`** — the fault caught at the edge of a request. It logs one
`[REQUEST_FAULT]` line, writes the **platform** alarm row (an `AuditLog` with action
`PROCESS_FAULT` and **no** `companyId`, which is the store ruling B put on the platform screen),
and then answers the request with one sentence that carries no internals. It never throws: if the
row cannot be written, a second tagged line says `NOT RECORDED` and the request is still answered.

The reason the alarm is raised *here* rather than left alone: **a fault we catch is a fault the
process-wide catch will never see.** Catching it to answer the request would otherwise have made
the system quieter, which is the opposite of this phase.

**`src/services/jobs/job-alarm.ts`** — what a scheduled job raises. Two functions, because a job
fails in two ways:

- `raiseJobFailureAlarm` — the job **threw**.
- `raiseJobSummaryAlarm` — the job **finished and handed back errors**. `JobRunSummary.errors` is a
  list of strings; a run that could not process four companies returns four of them and throws
  nothing. That is the one that would have stayed silent for ever, and `auto-generate-invoices` is
  one of those jobs.

Whose alarm it is: a run scoped to one company raises **that company's** `PostingFailure`
(operation `SCHEDULED_JOB`, sourceId the job's name); the hourly tick runs across every company and
has no company of its own, so it raises the **platform** alarm. No company is invented for a
platform-wide run, and no company is shown another company's failure — ruling B's first rule.

## The four hangs, closed

| Where | What changed |
|---|---|
| `requireManagerScope` (41 manager routes) | the read is inside a `try`; a rejection answers and raises. `next()` stays **outside** the try, so what the route itself throws is still the route's to answer |
| the three WhatsApp connect handlers (admin, platform, utility) | the `await` **inside the catch** is wrapped; its failure raises the alarm and the handler falls through to its own `400`, which carries the original error — the more useful sentence of the two |
| `injectUtilityParentCompany` | the same guard, with its comment saying plainly that **no route mounts it today** |

## The two refusals that read as crashes

| Where | Before | After |
|---|---|---|
| deleting a login that uploaded a document | `500 "Failed to delete user"` | **409** `USER_HAS_UPLOADED_DOCUMENTS`, naming how many documents still name it |
| deleting a company that still has records | `500 "Failed to delete company"` | **409** `COMPANY_NOT_EMPTY`, naming each kind and how many |

Both were pinned at 500 by live-Mongo tests, because the 500 was the status of the Prisma error they
replaced (ADR-018). Those two tests move with the code in the same commit, so the pin moved
deliberately rather than quietly.

## What I did not do, and why

- **I did not uncomment `startAutomationScheduler()`** (`src/index.ts:364`). Switching it on starts
  automatic invoicing on a timer against whatever data exists. That is your decision and one of the
  first-real-data gates. The alarm is in place for when you make it.
- **One alarm per failed job per tick, with no storm collapsing.** The process-wide catch collapses
  repeats inside a 60-second window; this does not. With eight jobs on an hourly tick the worst case
  is eight rows an hour, which I judged better than a quiet hour.
- **No request context.** The alarm still cannot name the company, the user or the route of the flow
  that failed, because the codebase has no `AsyncLocalStorage`. What it can name, it names: the
  place, by the name a person would use (`requireManagerScope`,
  `POST /admin/settings/whatsapp/web/connect`).
