# Phase 0 questions, round 2 (DRAFT)

**Date:** 2026-11-06 · **Status:** draft, collected during the step 1a, step 2 and Tier 1 work. It is **not yet put to the interrogator**. Round 2 should be asked with the specification PDFs in `docs/spec/`, which are **still missing**.
**Sources:**
- `docs/findings/SCHEDULER-in-production.md`
- `docs/findings/S6-cancelled-membership.md`
- `docs/findings/ARCHITECTURE-TEST-report.md`
- `docs/findings/TIER-1-fixes.md`
- `docs/findings/M2-M3-historical-survey.md`
- `docs/plans/ANONYMISATION-procedure.md` §7
- `docs/plans/PHASE-0-harness-proof.md` and the mask register

The items are ordered by what they unblock.

## A. Blocking the baseline (step 1b) or a deploy

| # | Question | Unblocks | Source |
|---|---|---|---|
| A1 | **Place the five specification PDFs in `docs/spec/`.** | Round 2, and the ADR-009 check | Answers §0.1 |
| A2 | **Placeholder-email pattern** (answers file §4.2). Is there one, even if the answer is "none"? The anonymiser won't start without an answer. | Anonymisation; Person backfill | Anonymisation Q-A7 |
| A3 | Who **approves** an anonymisation run, and who **operates** it? Can a two-person rule be met? Confirm that AI agents never run the anonymiser and never see raw data or the key. | Anonymisation | Q-A2, Q-A3, Q-A13 |
| A4 | Where is **production MongoDB** hosted, which version is it, is there a secondary, and who creates a temporary **read-only user**? | Anonymisation; the M2 and M3 survey | Q-A6; M2/M3 survey |
| A5 | **Which data-protection law applies** (Somalia's Data Protection Act 2023? Somaliland? GDPR for diaspora residents)? Do client contracts allow using their data for testing? | Anonymisation | Q-A1 |
| A6 | Key and archive handling: the key is destroyed with no escrow, the encrypted archive is kept until cutover plus 30 days, and the anonymised copy is never on laptops. Do you agree? | Anonymisation | Q-A4, Q-A5 |
| A7 | Production's **Spaces endpoint and bucket**, so S2's `*.digitaloceanspaces.com` wildcard can be narrowed to exact hosts. Is `skynova.dev` still used? | S2 hardening (deployable as is) | TIER-1 R1, R4 |
| A8 | **Go-ahead to deploy Tier 1** (S1, S2, S4 branches, reviewed as READY WITH NOTES). Who deploys, and when? | Tier 1 bake; the ADR-017 clock | TIER-1-fixes |

## B. Is the automation running in production? (O1)

| # | Question |
|---|---|
| B1 | On the droplet, send the output of `git -C /root/server-skyproperty remote -v` and `git -C /root/server-skyproperty log -1 --format='%H %ad %s'`. Production deploys pull that checkout's own remote, which may not be the Sukaan baseline. |
| B2 | Does that checkout's `src/index.ts` call `startAutomationScheduler()`? If it was commented out, when and why? |
| B3 | Does `pm2 logs property-server --lines 2000 \| grep -i automation` show "Automation scheduler registered" or hourly "Automation cron tick" lines? |
| B4 | Is there a root crontab, a file in `/etc/cron.d/*`, or a second pm2 process that calls the run endpoints? |
| B5 | Is `AUTOMATION_DISABLED` or `AUTOMATION_CRON` set in production? A yes/no and the cron value are enough. |
| B6 | Is any production API served from Vercel (`Backend/vercel.json`), or is the droplet the only host? |
| B7 | Does the client believe invoices and reminders run automatically? |
| B8 | Where are the commits between 2026-08-18 and 2026-11-06? Running `git log -S startAutomationScheduler` there would date the change. |

Once production read access exists, the database can answer B on its own. Queries Q1 to Q6 in the scheduler finding are read-only.

## C. Memberships and the company switch (S6, held)

| # | Question | Source |
|---|---|---|
| C1 | Nothing in the code sets a membership to CANCELLED, and a CANCELLED row would stay writable **for ever**, not until its end date. Should a company be able to cancel its own subscription and keep access until the paid period ends? The recommended fix is to check the end date before the CANCELLED short-circuit, with no new REVOKED state. | S6 finding |
| C2 | Switching a company off (`Company.isActive=false`) makes it read-only, but users can still log in. Is that what you want, or should it lock users out? The toggle writes no audit log. | S6 finding |
| C3 | Is there a billing UI outside `Frontend/`, or are membership rows edited directly in the database? | S6 finding |
| C4 | `CompanyController.ts:513` may disable a company whenever an update leaves out `isActive`. Should this be investigated as a defect? It hasn't been checked against what the edit page sends. | S6 finding (side note) |
| C5 | Should `membership-expiry` come off the company ADMIN "Run jobs now" list and get a platform-staff trigger? After S1 it only processes the caller's own company. | TIER-1 Q4 |

## D. Architecture rules (step 2 spike)

| # | Question |
|---|---|
| D1 | May `pm`, `utility` and `shop` read `stock` and `hr`? CONTEXT.md says any Module may use them. Today the test denies it, which costs 6 schema and 19 code allowlist entries. |
| D2 | Plan limits: Company points at `billing`, and core and hr call plan-limit checks. Should the limit check be a `platform` port? |
| D3 | Which area do Role Assignments (ADR-015) belong to: platform, core or pm? StaffAssignment is placed in `pm` for now. |
| D4 | Should SmsBatch and SmsMessage refer to a Building opaquely, or may `platform` read `core`? |
| D5 | Should `User.utilityCompany` and `utilityCompanyIds` move to the `utility` side? |
| D6 | Should journal-line dimensions (`JournalLine.supplierId`) be opaque, like `sourceId` (ADR-009)? |
| D7 | Books code reads module Source Documents in 107 places. Is read-only reconciliation acceptable, or must it be inverted? |
| D8 | Should the core-mirror snapshot also cover `platform` models (Company has 72 mirrors, User 29) and `books` models? |
| D9 | Should an id-named `@db.ObjectId` field with no declared relation count as a stored link? It is enforced as one today. |
| D10 | Do reports and dashboards need a convention that allows cross-area reads? Is leaving routes unchecked right? |
| D11 | Should stale allowlist and snapshot entries fail the build, as they do now, or only warn? |
| D12 | Placements made on judgement: UtilityCharge, FinancialPayment and OwnerLedgerTransaction go to pm; BulkUtilityBill and BulkUtilityBillPayment go to utility (they are arguably stock supplier bills); PlatformWaafiPayTransaction goes to billing. Should any of these change? |

## E. Anonymisation details

| # | Question | Default |
|---|---|---|
| E1 | Does ADR-024 condition 1 ("created by the system's owner-occupier flow") depend on AuditLog? That decides whether AuditLog is scrubbed or excluded. | Scrub |
| E2 | Should message and log collections be excluded instead of scrubbed? May HR and payroll data be in the snapshot at all? | Scrub; HR included |
| E3 | Should client company names and domains be pseudonymised? | Yes |
| E4 | May collections that exist in production but not in the schema (for example `RentPayment`) be excluded? | Exclude |
| E5 | Who must be told if there is a breach? | — |

## F. Security follow-ups (not in Tier 1; candidates for ADR-034 triage)

| # | Question |
|---|---|
| F1 | **Every uploaded file is `public-read` in Spaces** (`lib/digitalocean-spaces.ts:295`), so tenant ID scans can be fetched by anyone with the URL. Should this be Tier 1, Tier 2 or Phase 1? |
| F2 | The token blacklist is in memory per process, so a logout is forgotten on restart and isn't seen by other instances. `blacklistAllUserTokens` (on password change) *removes* the user's existing tokens from the blacklist. Which tier? |
| F3 | The utility portal's Automation page calls a route that doesn't exist (404 today). Is that page meant to work? |

## G. Data access

| # | Question |
|---|---|
| G1 | For the M2 and M3 survey: can you provide a read-only production user (ideally on a secondary), or the anonymised snapshot once approved, plus production API logs (`P2002` errors on `Invoice_companyId_invoiceNumber_key`)? The only credential on this machine points at a development database (1 company, 2 invoices). |
| G2 | Answers file §4.1, §4.3 and §4.4 are still open: people at more than one company, Units with no Owner, and external readers of collection names. |

## H. From the harness (step 1a)

See `docs/plans/PHASE-0-harness-proof.md`, `docs/plans/PHASE-0-mask-register.md` and `docs/plans/PHASE-0-harness-ledger-review.md`.

| # | Question |
|---|---|
| H1 | **Review the mask register** (4 of 10 entries: id labels, `createdAt`/`updatedAt` replaced by rank, and two tie-break sorts). This is required before step 1b (ADR-016). Should the `createdAt` rank also apply at the rehearsal, where those values are real? |
| H2 | Do you accept **comparing** invoice and receipt numbers (M2, M3) rather than masking them? It works because the harness seeds `crypto.randomInt` and runs one request at a time. It breaks if a Phase 0 step adds or reorders `randomInt` calls. |
| H3 | The rehearsal on the anonymised snapshot needs a frozen time later than the snapshot's newest data, a scenario written for real data, and the owners and period to exercise. Who picks the owners and period? |
| H4 | Should every Phase 0 backfill have to run inside the harness (through its `GM_BEFORE_EXERCISE` hook)? Otherwise the leak check fails, because the backfill writes real timestamps. |
| H5 | Coverage gaps: middleware, manager scope, manual `createInvoice`, WaafiPay, deposit settlement, back rent and deposits on bulk invoices, and concurrency. Should these be closed by extending the demo seed, or by adding scenario steps? (The ledger review ranks them.) |

## I. Reconciling with `docs/findings/CODE-ANSWERS-ROUND-1.md` (appeared 07:15, not yet committed)

| Topic | That file says | What the agents found | Decision needed |
|---|---|---|---|
| S6 | Cleared for Tier 1. Fix: delete the CANCELLED short-circuit, with no new state. | The same diagnosis and fix (`S6-cancelled-membership.md`). Nothing in the code ever sets CANCELLED today. **Held, not built**, as the overnight brief instructed. | I1: build S6 on its own branch, as the fourth Tier 1 fix? |
| S1 fix | Accept `?companyId=` only from `GLOBAL_ADMIN`. | `/admin` is ADMIN-only (`routes/admin/index.ts:76`), so no global admin can reach it. The branch therefore ignores the parameter for everyone, and the reviewer confirmed no legitimate path used it. | I2: confirm. Also, does any operator script or bookmark pass `companyId`? (That file §8 asks the same.) |
| Scheduler | Off; nothing in the repo turns it on. | True for the Sukaan baseline. **But** the predecessor repo had it live up to 2026-08-18, and production deploys `git pull` the droplet's own checkout, so **production may be running it**. ("node-cron is never used" is not right: `scheduler.ts` uses it.) | Questions B1 to B8 |
| Placeholder emails | No pattern exists. Replace pattern matching with a report of owner emails grouped by domain, and a human marks the fabricated domains. | The anonymisation procedure and ADR-022 assume a pattern predicate. | I3: amend ADR-022 and ADR-024 to the domain-report approach? (This also changes anonymisation Q-A7.) |
| Fact 4.1 | Answered by the global `User.email @unique`. | Consistent with ADR-022. | None. Drop it from the list. |
| Collection names | Three in-repo call sites; six existing `@@map` names. | The architecture test register already records all six mapped names, and fails if a collection name changes. | None |

