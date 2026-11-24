# Phase 0 golden-master harness: how it runs, and the proof that it works

**Plan step:** 1a (ADR-035). This proves the harness on the **demo seed** only. It is not the baseline: step 1b captures that on the anonymised production snapshot, after the gate items.
**Date:** 2026-11-06
**Code:** `sukaan-api` branch `spike/golden-master-harness`:
- `1c3626c` adds the harness;
- `dcbb904` adds the pinning tests;
- `051f8c4` fixes the compare tool's diff layout and doesn't touch the run.

The proof runs below used `dcbb904`. No product code was changed.
**Related:** `docs/plans/PHASE-0-mask-register.md` (DRAFT, 4 of 10 entries), `docs/known-bugs-phase0.md`.

## 1. How to run it

Prerequisites:
- MongoDB 8.x `mongod` installed locally. On Windows the harness finds `C:\Program Files\MongoDB\Server\8.2\bin\mongod.exe`; set `GM_MONGOD` to use another binary.
- `node_modules` installed. No new dependency was added.

```bash
# from sukaan-api/
npm run golden-master:mongo -- up            # start mongod + rs.initiate() if needed (idempotent)
npm run golden-master:run -- --out golden-master-out/baseline
npm run golden-master:run -- --out golden-master-out/candidate
npm run golden-master:compare -- golden-master-out/baseline golden-master-out/candidate   # exit 0 = identical
npm run golden-master:mongo -- down          # stop mongod when finished
npm run golden-master:typecheck              # type-checks the harness scripts
```

**Database.** There is one local, disposable replica set:
- dbpath `C:\dev\sukaan-wt\.mongo-harness`;
- port `27117`, bound to `127.0.0.1` only;
- `--replSet rs0`;
- database `sukaan_golden_master`.

`local-mongo.ts up` starts `mongod` detached and runs `replSetInitiate` if needed. `golden-master:run` also does this on its own. Every run then **drops the database** and recreates the indexes with `npx prisma db push --skip-generate` before seeding. The run refuses any `DATABASE_URL` that isn't `127.0.0.1:27117` without credentials. It also applies the demo seed's own locality guard (`decideDemoSeedRun`). The settings can be overridden with `GM_MONGO_PORT`, `GM_MONGO_DBPATH`, `GM_DB_NAME` and `GM_OUT`.

**Migration hook.** Set `GM_BEFORE_EXERCISE=<module>` and its default export, `async (client) => void`, runs after the seed and before the exercise, with the same controls in force. Phase 0 steps should run their backfills through this hook. A migration run in a separate process would stamp real wall-clock times, and the leak check would fail it.

**Run time.** One run takes about 1.5 to 2 minutes on this machine: roughly 15 to 25 s to drop and push, about 60 s for the seed, and about 20 s for the exercise.

## 2. What a run does

1. Prepares the database as above.
2. Installs the **controls** (`scripts/golden-master/controls.ts`). They apply in the harness process only.
3. Seeds the demo Company with `seedDemoCompany` from `src/prisma/demo-company.ts`, the same function `scripts/seed-demo-company.ts` calls. It builds 3 Buildings, 40 Units, 6 Owners, 32 Leases and three months of history (Dec 2024 to Feb 2025) through the app's services.
4. Exercises the four outputs through the **real Express handlers**, called in-process with a request/response double (`scenario.ts`). The recorded value is the HTTP status plus the JSON body as it would go on the wire. ADR-018 freezes that body.
5. Writes canonical JSON (`canonical.ts`) and `manifest.json`. The manifest lists each file's endpoint, its screen, and the register entries applied to it.
6. Runs the **leak check**. It restores the real clock, then scans every document in every collection. If any stored `Date`, or any ObjectId's embedded timestamp, falls within the real run window (±10 minutes), the run fails.

### Controls (they fix the input; they are not masks)

| # | Control | Why |
|---|---|---|
| C1 | `TZ=UTC` for the process. `BUSINESS_TZ` and the WaafiPay, SMS, SMTP and Resend keys are unset, and `NODE_ENV=test`. | `startOfDay`, `getFullYear` and period boundaries use the process timezone (known bug row 7). Production runs in UTC. |
| C2 | Frozen JS clock. `new Date()`, `Date.now()` and `Date()` return **2025-03-18T09:00:00.000Z**. Dates built from arguments are untouched. | Statuses and "today" are computed from the clock (known bug 3). |
| C3 | Seeded `Math.random`, `crypto.randomInt` and `crypto.randomUUID`, each with its own stream. | Random invoice numbers (M3) and random keys (known bug 4). An extra call to one stream never shifts another. |
| C4 | **Engine-side defaults.** A Prisma query extension on the harness client fills in what the Rust query engine would otherwise take from the real clock and a random counter: ids (deterministic and increasing), `createdAt` and every `@updatedAt` (an audit clock that starts at the frozen instant and moves 1 ms per write, so creation order is kept), and every other `@default(now())`, which gets the frozen instant. It handles nested writes, `createMany` and `upsert`, and it never replaces a value the code supplies. | Bulk and auto invoices don't set `invoiceDate`, so without C4 the invoice date and its journal date would follow the wall clock (known bug row 6). |

The extension is installed by placing the controlled client in `globalThis.__prisma`. `src/lib/prisma.ts` already reuses that variable, so every service and handler shares the controlled client. The run checks this and stops if it isn't so.

**Why the audit clock ticks instead of standing still.** Deposit settlement, stock FIFO and schedule lookups order by `createdAt` or break ties on it. A constant `createdAt` would turn those orderings into ties, which would change behaviour. The ticking values are deterministic but shift if a Phase 0 step adds writes, so the outputs rank them (mask register R2).

## 3. The outputs: what each covers, and what it doesn't

The open month is March 2025. "Today" is 18 March.

| File | Endpoint (handler) | Screen / PDF | Covers | Doesn't cover |
|---|---|---|---|---|
| `01-invoice-generation/bulk-preview.json` | `GET /api/v1/admin/financial/invoices/bulk-generate/preview?periodStart=2025-03-01&periodEnd=2025-03-31` | Invoices > Bulk generate (preview table) | 32 eligible leases, deposit status, arrears detection, in-house utility rates, previous meter readings | Rows with arrears or uninvoiced deposits: the demo has none (`arrearsLeaseCount: 0`, `unpaidDepositCount: 0`) |
| `01-invoice-generation/bulk-generate.json` | `POST …/invoices/bulk-generate` (request recorded) | Bulk generate (Generate button) | 24 invoices (Hodan Towers, Bakara Plaza): `rentPeriods`, utilities from meter readings (electricity, water, waste), `utilitiesMonth: 2025-02`, the invoice numbers | Back rent on the same invoice, a deposit on a bulk invoice, utility errors |
| `01-invoice-generation/auto-generate.json` | `POST …/invoices/auto-generate` | Invoices > Auto-generate (the same service as the `auto-generate-invoices` job) | 8 invoices (Waberi Heights), rent from the live lease, the due day | The job wrapper (`jobs/auto-invoice.job.ts`): its timezone gates and `autoInvoiceLastRunAt` |
| `01-invoice-generation/invoice-list-2025-03.json` | `GET …/invoices?month=3&year=2025&limit=100` | Invoices list | 32 March invoices, status (OVERDUE computed at creation), collected split. Register R3 sorts the rows. | Other filters and tabs |
| `01-invoice-generation/invoice-details-2025-03.json` | `GET …/invoices/:invoiceId` for each March invoice | Invoice detail and **invoice PDF data** | Charges, collected split, utility lines with readings | The PDF rendering (drawn in the browser, ADR-016) |
| `02-payment-allocation/transcript.json` | `POST …/payments` and `POST …/payments/bulk`: 12 scripted steps, each with its request, status and body | Record Payment; Bulk record payments | P01 partial with the default split; P02 exact settlement; P03 a payment on a PAID invoice (400); P04 overpayment by 0.01 inside the 0.02 tolerance (201); P05 overpayment by 50 (400); P06 a split the user names (rent and electricity); P07 a fractional 33.335; P08 a user-typed receipt number; P09 a partial payment on February's arrears; P10 bulk across 3 invoices; P11 bulk with a duplicate (400, nothing saved); P12 bulk above the balance (400) | WaafiPay (`finalizeWaafiPayTransaction`), deposit settlement, refunds, cancellations, `fixPaymentSplit` |
| `02-payment-allocation/payments.json` | `GET …/payments/:id` and `GET …/payments/:id/receipt-context` for the 10 payments created | Payment detail; **rent receipt PDF, SMS and email data** | The stored allocation, `ownerAccount` (fee and net), receipt template variables | Sending the receipt |
| `02-payment-allocation/invoices-after.json` | `GET …/invoices/:invoiceId` for the 11 invoices the script touched | Invoice detail after payment | Status, balance and collected split after each scenario | — |
| `03-owner-statement/owner-abdirahman-ledger.json` | `GET /api/v1/admin/owners/:ownerId/ledger?page=N&limit=200&includeOwnerships=true`, every page | Owner profile > Ledger (**the owner statement as delivered today**) | 109 rows: RENT_INCOME, SERVICE_FEE (10 %), OWNER_PAYOUT, OWNER_INVOICE_PAYMENT, OWNER_CHARGE; running balances; 16 Ownerships with fee settings (register R4) | A period filter or opening balance (the endpoint has neither); the owner portal view (`getPropertyOwnerFinancials`) |
| `03-owner-statement/owner-mohamed-ledger.json` | as above | as above | 24 rows: a FIXED fee (25), OWNER_TOP_UP, an OWNER_CHARGE from supply usage | as above |
| `04-trial-balance/trial-balance-2025-02-28.json` | `GET /api/v1/admin/accounting/reports/trial-balance?asOf=2025-02-28` | Accounting > Account balances | 31 accounts, balanced (90,694.80), the seed's whole history | Balance Sheet, P&L, health check (same data, other builders) |
| `04-trial-balance/trial-balance-2025-03-31.json` | `…?asOf=2025-03-31` | as above | Adds March invoices (dated by C4 at the frozen instant) and the scripted payments (dated by `paidAt`) | as above |

**Not covered at all, by design or not yet:**
- Middleware: authentication, `requireWritableCompany`, `sanitizeAll` and rate limits. The handlers are called directly.
- Manager scope: every call is a Company ADMIN.
- The manual `createInvoice` and `updateInvoice` handlers.
- Owner Invoices as an output in their own right. They appear only through the owner statement and the TB.
- WaafiPay, PDF bytes and messaging.
- Concurrency. The harness is sequential, so the M2 and M3 races can't happen in it. The pinning tests cover them instead.

**Specific to the demo seed:**
- The scenario is written for the demo seed's calendar and names.
- For the step 1b rehearsal on the anonymised snapshot:
  - the frozen instant must be set **after** the snapshot's latest data;
  - the scenario needs its own selections.

  See Round-2 questions.

## 4. Proof

### 4.1 Two runs from fresh databases on unchanged code

Commands (Git Bash, `sukaan-api/` at `dcbb904`, clean tree):

```text
$ npm run -s golden-master:run -- --out golden-master-out/run-1      # 2026-11-06T04:27:53Z – 04:30:00Z
  database dropped and indexes pushed (17.7s)
  seeding demo Company at frozen now 2025-03-18T09:00:00.000Z
  seeded (82.4s): books start 2024-12-01, history December 2024, January 2025, February 2025
  …
  engine defaults supplied: 3753 ids, 4441 audit stamps, 32 business 'now' stamps
  wrote 12 outputs + manifest.json (123.4s total)
  leak check: no stored Date or ObjectId timestamp falls in the real run window
$ npm run -s golden-master:run -- --out golden-master-out/run-2      # 2026-11-06T04:30:00Z – 04:31:31Z
  database dropped and indexes pushed (14.9s)
  seeded (53.0s): …
  wrote 12 outputs + manifest.json (87.3s total)
  leak check: no stored Date or ObjectId timestamp falls in the real run window
$ npm run -s golden-master:compare -- golden-master-out/run-1 golden-master-out/run-2
13/13 files identical.        (exit 0)
```

### 4.2 Third run, in a separate process, at a different wall-clock time

Run 3 was a new process, started 13 minutes after run 1 at a different wall-clock time. It ran at `051f8c4`, which differs from `dcbb904` only in `compare.ts`, so the run path is identical. It was launched with a hostile environment:
- `BUSINESS_TZ=America/New_York` reached Node, and the harness unset it.
- `TZ=Pacific/Kiritimati` did not reach Node, because Git Bash drops `TZ` for native programs. Node therefore started in the machine's own zone, Africa/Nairobi (UTC+3), as runs 1 and 2 did. The harness's runtime `TZ=UTC` takes effect: a check shows `new Date(0).getHours()` going from 3 to 0 after the reset.

```text
=== RUN 3 start 2026-11-06T04:40:58Z
$ TZ=Pacific/Kiritimati BUSINESS_TZ=America/New_York npm run -s golden-master:run -- --out golden-master-out/run-3
  database dropped and indexes pushed (14.0s)
  seeding demo Company at frozen now 2025-03-18T09:00:00.000Z
  seeded (65.0s): books start 2024-12-01, history December 2024, January 2025, February 2025
  engine defaults supplied: 3753 ids, 4441 audit stamps, 32 business 'now' stamps
  wrote 12 outputs + manifest.json (98.8s total)
  leak check: no stored Date or ObjectId timestamp falls in the real run window
=== RUN 3 end 2026-11-06T04:42:40Z
$ npm run -s golden-master:compare -- golden-master-out/run-1 golden-master-out/run-3
13/13 files identical.        (exit 0)
```

The frozen clock holds across real time. Runs 1, 2 and 3 took place at 04:28, 04:30 and 04:41 UTC, in three processes, and produced the same bytes. In each, the leak check found no stored value from the real run window.

### 4.3 sha256 per file, runs 1 to 3

Runs 1, 2 and 3 have the same hash for every file. Each value below was printed by `golden-master:compare` for both sides.

| File | sha256 (run 1 = run 2 = run 3) |
|---|---|
| `01-invoice-generation/auto-generate.json` | `b1d3522ab1177ebe171d06f620608e5cd49f46e1ffcc44476d2507fbb344da58` |
| `01-invoice-generation/bulk-generate.json` | `86e0f6adf64fd6da1994afe6583545604299f123c7bd295887c77b4581d97fa3` |
| `01-invoice-generation/bulk-preview.json` | `278982ce07814cd4a8a50fdb07ebad158f30145e5ecffcf7cbd962bc1825f6f3` |
| `01-invoice-generation/invoice-details-2025-03.json` | `958f6c5baae9dc3f913023d026f6e816edd7ad8d8b0e3b759b16d5a19527d41c` |
| `01-invoice-generation/invoice-list-2025-03.json` | `bbaf51a0842bf1b45e0ab6d53fbdbf06b775039467c0099f42a756269a0e73ba` |
| `02-payment-allocation/invoices-after.json` | `762351458d88fe6236ec1a99cea58535b46d810859691a64d73db9137e8dd481` |
| `02-payment-allocation/payments.json` | `2511760440074fcecd43b5849340e2e5c257e1e3dcbb0b324e3d0d7aefae6579` |
| `02-payment-allocation/transcript.json` | `6d0a2f97e208dbf205241ae341fecb8072d379f34a8b0d3158f56748394b0eef` |
| `03-owner-statement/owner-abdirahman-ledger.json` | `8ceb54fbdf5f137bfc159db6333a6d818194e5591ac236bdebac12722cd61b20` |
| `03-owner-statement/owner-mohamed-ledger.json` | `b07c608da0df7af92154e29283258f7d5c211662db66e684ad025e91627e2539` |
| `04-trial-balance/trial-balance-2025-02-28.json` | `92bcdff43be6e936dbd3fa3476fc3e833f0dcc9b14cfff8647bd26f1984d8883` |
| `04-trial-balance/trial-balance-2025-03-31.json` | `d1ece68df655694053c2c198f942a91dd4a1ca208784c57211dddd6ddbcc8a07` |
| `manifest.json` | `67875b77f286e2c7d0f178814e33fada8deb1965c5ab328d077762156fe50e0c` |

`run-reverted` (§4.4) and `run-hook` (§4.5) match this table too. Two earlier development runs produced the same 12 output hashes. Their `manifest.json` differed only because the R4 description wasn't yet in it.

### 4.4 The gate can fail

A deliberate, **uncommitted** one-cent change to a money path: the percentage Service Fee rounds down instead of half-up.

```diff
--- a/src/services/owner-ledger.service.ts
+++ b/src/services/owner-ledger.service.ts
@@ -20,7 +20,7 @@ export function computeFeeAmount(
   if (feeType === "PERCENTAGE") {
-    return Math.round(((rentAmount * feeValue) / 100) * 100) / 100;
+    return Math.floor(((rentAmount * feeValue) / 100) * 100) / 100; // GATE DEMO: deliberate one-cent rounding change, NOT to be committed
   }
```

Rerun (`run-mutant`, 2026-11-06T04:32:24Z – 04:33:51Z), then compare against run 1 (trimmed):

```text
$ GM_DIFF_LINES=40 npm run -s golden-master:compare -- golden-master-out/run-1 golden-master-out/run-mutant
file                                                sha256 (baseline)                                                 result
01-invoice-generation/auto-generate.json            b1d3522a…  identical
…
02-payment-allocation/payments.json                 25117604…  DIFFERS (candidate 9c572f92b6ddfe0f…)
02-payment-allocation/transcript.json               6d0a2f97…  identical
03-owner-statement/owner-abdirahman-ledger.json     8ceb54fb…  DIFFERS (candidate c79fd246ba8b91e1…)
03-owner-statement/owner-mohamed-ledger.json        b07c608d…  identical
04-trial-balance/trial-balance-2025-02-28.json      92bcdff4…  DIFFERS (candidate 746865c820e85728…)
04-trial-balance/trial-balance-2025-03-31.json      d1ece68d…  DIFFERS (candidate 5ff8e0842588db11…)
manifest.json                                       67875b77…  identical

=== 02-payment-allocation/payments.json ===  (- baseline, + candidate)
@@ line 1495 @@
            "ownerAccount": {
              "creditedAmount": 123.45,
-             "feesTotal": 12.35,
-             "netAmount": 111.1,
+             "feesTotal": 12.34,
+             "netAmount": 111.11,

=== 03-owner-statement/owner-abdirahman-ledger.json ===  (- baseline, + candidate)
@@ line 2 @@
-         "balance": 13494.41,
+         "balance": 13494.43,
@@ line 434 @@
-             "amount": 12.35,
+             "amount": 12.34,
-             "note": "Service fee $12.35",
+             "note": "Service fee $12.34",
… 388 more diff lines (GM_DIFF_LINES to show more)

=== 04-trial-balance/trial-balance-2025-03-31.json ===  (- baseline, + candidate)
@@ line 216 @@
            "name": "Service Fee Income",
-           "credit": 3539.89,
+           "credit": 3539.87,

9/13 files identical; 4 differ.        (exit 1)
```

One payment's fee drifted by one cent: P10's 123.45 at 10 % gives 12.345, which now rounds to 12.34. The drift reached the payment detail, the owner statement and its running balances, Owner Funds Payable and Service Fee Income in both trial balances. The February TB differs too, because seed-time fees changed.

**Reverted** (`git checkout -- src/services/owner-ledger.service.ts`, tree clean), rerun (`run-reverted`, 04:34:37Z – 04:36:39Z), compared:

```text
$ npm run -s golden-master:compare -- golden-master-out/run-1 golden-master-out/run-reverted
13/13 files identical.        (exit 0)
```

### 4.5 The masks absorb Phase 0-style writes (R1, R2)

A throwaway hook (`GM_BEFORE_EXERCISE`, not committed) ran between the seed and the exercise. It created 40 extra `AuditLog` rows and updated 10 Tenant rows, as a Phase 0 backfill would. The run used 40 more ids, 50 more audit stamps and 40 more `now()` stamps (3793 / 4491 / 72 against 3753 / 4441 / 32), so every raw id and audit stamp written afterwards differs. After canonicalisation:

```text
$ npm run -s golden-master:compare -- golden-master-out/run-1 golden-master-out/run-hook
13/13 files identical.        (exit 0)
```

## 5. Test suite and type check

Baseline (the brief): 59 files, 684 tests, `tsc` clean.

```text
$ npx vitest run
 Test Files  63 passed (63)
      Tests  697 passed (697)
$ npx tsc --noEmit          → exit 0
$ npm run golden-master:typecheck  → exit 0
```

The 4 new files and 13 new tests are the pinning tests in `docs/known-bugs-phase0.md`. All 684 baseline tests still pass.

## 6. Residual risks and notes

- **Float sums in the TB.** `getLedgerTotals` uses a MongoDB `groupBy` `_sum` over Float `debit` and `credit`, and the order in which MongoDB adds them isn't guaranteed. The amounts are 2-dp and are rounded to cents afterwards, so a different result would need a sum to land within about 1e-9 of a half cent. That didn't happen in five full runs. It would show up as a one-cent TB diff, not a silent pass.
- **The ObjectId → model map** comes from ids created through the harness client. An id in an output that wasn't created that way (a raw write, or a pre-existing snapshot document) fails the run as `UnknownId`. For the rehearsal, the map must be seeded from the snapshot's collections.
- **New randomness consumers.** If a Phase 0 step adds `crypto.randomInt` calls, the invoice-number stream shifts and the gate fails where nothing is wrong. The fix is a separate stream for the new caller, not a mask. Tier 2 M3 removes the dependency.
- **The scheduler is off (O1).** Nothing here switches it on. The harness calls the auto-generate handler directly.

## 7. Round-2 questions (for the human)

1. **Review the mask register** (`PHASE-0-mask-register.md`, 4 of 10). In particular: should R2, the ranked audit stamps, also apply at the rehearsal, where the stored `createdAt` values are real?
2. **M2 and M3 are controlled, not masked.** `known-bugs-phase0.md` used to say "Masked". The harness now seeds `crypto.randomInt` and **compares** invoice and receipt numbers. That makes the gate stronger, but it depends on no Phase 0 step adding `randomInt` calls. Do you accept this, or should `invoiceNumber` be masked anyway?
3. **The rehearsal (step 1b)** needs three harness changes before it can run on the anonymised snapshot:
   - a frozen instant after the snapshot's latest data (today it is a constant);
   - a scenario written for real data (which owners, which period, which invoices to pay);
   - the ObjectId → model map built from the snapshot's collections.

   Who chooses the owners and period for the rehearsal?
4. **Migrations run under the harness controls.** Should it be a Phase 0 rule that every backfill is runnable through `GM_BEFORE_EXERCISE`? Otherwise the leak check fails it.
5. **Coverage gaps the demo seed can't reach:** back rent and deposits on bulk invoices, deposit settlement (the M2 path), WaafiPay, the manual `createInvoice`. Closing them means extending `src/prisma/demo-company.ts` or adding scenario steps. Which do you prefer?

## Independent re-run by the orchestrator (2026-11-06, later the same day)

The orchestrator ran the harness twice more from freshly dropped databases (`orch-1`, `orch-2`), at a different wall-clock time from the agent's runs, using the documented commands. Results:
- `compare orch-1 orch-2`: **13/13 identical**, exit 0.
- `compare orch-1 run-1` (the agent's first run, hours earlier): **13/13 identical**.
- The `manifest.json` sha256 is `67875b77f286e2c7d0f178814e33fada8deb1965c5ab328d077762156fe50e0c` in both comparisons.
- mongod was stopped afterwards.


---

# Revision 2 (2026-11-06, after the ledger review)

The ledger review (`PHASE-0-harness-ledger-review.md`) found the gate adequate for steps 3 to 7 after two cheap fixes, and **not adequate for steps 8 and 9**. Revision 2 addresses its items in the priority order the orchestrator set. Everything above stays as it was: it proves revision 1 at `dcbb904`.

**Commits** (`spike/golden-master-harness`, author abdimalik; still no product code changed):

| Commit | What |
|---|---|
| `4f17d3f` | Mask fixes. R1 labels are now creation ordinals within the collection, built from the database. R2 ranks only stamps the harness wrote. R3 and R4 assert the handler's own order, then break ties only. A migration hook that inserts into an existing collection fails the run unless that collection is named in `GM_ALLOW_EXISTING_INSERTS`. The canonicaliser has tests (`src/test-support/golden-master-canonical.test.ts`, 5 tests). |
| `0a412a5` | New outputs: `04-trial-balance/journal-lines.json` (one readable line per journal line: date, source natural key, account, Dr/Cr, owner/unit/building/supplier as natural keys, memo, reversal flags); **all six** Owner statements; `04-trial-balance/books-health-check.json`. |
| `bbce6c1` | **Seed once, with baseline code.** `--save-seed <dir>` writes the seeded database as canonical Extended JSON plus the harness state (id counter, audit clock, random streams). `--from-seed <dir>` restores it, runs `GM_BEFORE_EXERCISE` (the step's backfill), then the scenario. A restored run on unchanged code is byte-identical to a fresh run. |
| `820114b` | The scenario reaches the states steps 8 and 9 touch, all through real handlers (R2.2). |

## R2.1 How a Phase 0 step is now gated

```bash
# once, on the baseline commit:
npm run golden-master:run -- --save-seed golden-master-out/seed --out golden-master-out/baseline
# on the step's commit (the backfill runs on legacy-shaped data, as at cutover):
GM_BEFORE_EXERCISE=scripts/<step>-up.ts npm run golden-master:run -- --from-seed golden-master-out/seed --out golden-master-out/candidate
npm run golden-master:compare -- golden-master-out/baseline golden-master-out/candidate
```

**Rule: a Phase 0 step may not change the seed (`src/prisma/demo-company.ts`) or the scenario (`scripts/golden-master/scenario.ts`) in the same commit as product code.** A step that needs new coverage adds it in a harness-only commit first, and the baseline is re-taken on the commit before the product change.

## R2.2 What the scenario now covers (new since revision 1)

| Area | Through | Output |
|---|---|---|
| Changes of Owner on Hodan Towers 201 (Abdirahman → Khadija) and Bakara Plaza G02 (Nimco → Fadumo), both from 1 Feb, each with an unpaid February invoice paid afterwards (P09, P19) | `POST /units/:unitId/ownerships` | `00-setup/actions.json`, payments, every Owner ledger, journal lines |
| A Company-owned, leased Unit (G04) given an Owner with **no fee settings**, then paid (P18) | same | `ownerAccount.feesTotal: 0`, Abdikarim's ledger |
| Non-empty `additionalFees` (FIXED 7.335, PERCENTAGE 2.5) on Waberi Heights 301, then paid (P14) | `PUT /units/:unitId/fee-settings` | OTHER_FEE rows in Khadija's ledger |
| Management Charge override 55 and **0** | `PUT /owners/:ownerId/units/:unitId/service-charge` | Owner Invoice drafts (`rate`, `rateSource`) and generated invoices |
| Payments for every Owner (P13–P16) and a Company-owned Unit (G03, the Rent Income side, P17) | `POST /financial/payments` | payments, ledgers, journal lines |
| A FIXED 25 fee paid in two parts (P20, P21). The fee is charged twice (M10, visible). | same | Mohamed's ledger |
| `fixPaymentSplit` on P06 (P22) | `POST /accounting/payments/:paymentId/split` | transcript, journal lines (reversal and re-post) |
| Lease termination on Hodan Towers 403: deposit 650 split as 400 to unpaid rent, 150 damages to the Owner, 50 cleaning, 50 refunded (P23) | `POST /leases/:leaseId/terminate` | the deposit-applied payments in `payments.json`, DAMAGE_DEDUCTION in Fadumo's ledger, journal lines |
| Owner Invoices for March: a draft for every Owner, generate preview, generate, detail | `GET/POST /financial/owner-invoices/...` | `02-payment-allocation/owner-invoices-2025-03.json` |
| Step 9 shim responses: unit list and detail, fee settings, unit assignment, owner units and summary, the unit-assignment list | the respective `GET` handlers | `05-unit-and-owner-screens/units-and-owner-units.json` |
| Occupancy as stored: `GET /owners/:ownerId` for every Owner, read **before** anything calls `reconcileOwnershipOccupancy` | `getOwnerById` | `05-unit-and-owner-screens/owner-profiles-stored-occupancy.json` |

Two existing defects are now visible in the outputs. They are pinned as behaviour, not fixed:
- **M6.** A February invoice paid after the change of Owner goes to the *new* Owner, at the unit's (old) fee settings. P19's fee is Nimco's 12 %, credited to Fadumo.
- **M10.** A FIXED fee is charged on each part-payment.

## R2.3 Proof

Two fresh runs on `820114b`, clean tree. Run A also saved the seed.

```text
=== R2 RUN A 2026-11-06T05:17:39Z – 05:19:14Z   (--save-seed golden-master-out/r2-seed: 3418 documents)
  engine defaults supplied: 3994 ids, 4800 audit stamps, 39 business 'now' stamps
  wrote 22 outputs + manifest.json (91.3s total)
  leak check: no stored Date or ObjectId timestamp falls in the real run window
=== R2 RUN B 2026-11-06T05:19:14Z – 05:21:04Z
  wrote 22 outputs + manifest.json (108.1s total)
  leak check: no stored Date or ObjectId timestamp falls in the real run window
$ npm run -s golden-master:compare -- golden-master-out/r2-run-A golden-master-out/r2-run-B
23/23 files identical.        (exit 0)
```

| File | sha256 (run A = run B) |
|---|---|
| `00-setup/actions.json` | `61129d649acb123c5523263149723206f843b3341bd69b96aaa33d7b0186f5bf` |
| `01-invoice-generation/auto-generate.json` | `b1d3522ab1177ebe171d06f620608e5cd49f46e1ffcc44476d2507fbb344da58` |
| `01-invoice-generation/bulk-generate.json` | `bfbea6d5a333bc7884fc51fcd2247f23ed622c6de577aef05cdc51fed80c1ad8` |
| `01-invoice-generation/bulk-preview.json` | `7b62c0b4e900e6fcbb9b3e00a148281427379011a507519ba8cc13a82b4ad41c` |
| `01-invoice-generation/invoice-details-2025-03.json` | `6824cc25a37317057de58d717737f5438c14d5a9ed81e7aa9b00dbbdcd497502` |
| `01-invoice-generation/invoice-list-2025-03.json` | `9e130b5e14e686622eb2661c292b003a5200c1550cb9e6606a3fc240621fe2ec` |
| `02-payment-allocation/invoices-after.json` | `9dda83f4519af4e7894bfe4ace214b0cb62d9258dfcf1323ad7a980121443edc` |
| `02-payment-allocation/owner-invoices-2025-03.json` | `589f493599af8339c7d6acbb2eb6cfd677faf7838934ed17557ef65e2108a6a6` |
| `02-payment-allocation/payments.json` | `69eab8dc98932abb0b4a505812335806a3c27571a1a9c054d3b788bc71c56c5b` |
| `02-payment-allocation/transcript.json` | `035b4ff26398f2c19ee355c99feeecf35d4238126661c4222dcba3840d5d5f23` |
| `03-owner-statement/owner-abdikarim-ledger.json` | `da9b6b665f98f127e78b396b32cc40e93e3f659211bac2c369c477f6d3dcff84` |
| `03-owner-statement/owner-abdirahman-ledger.json` | `d4fa8f9a9dff819bc5caaf9a2155788a54943c717a2f77f28ccf42ce872fbe37` |
| `03-owner-statement/owner-fadumo-ledger.json` | `c8c1bf21034e9d8b4fadf9f604abf418e71d0fbe264109fef9183b9ef81e65ac` |
| `03-owner-statement/owner-khadija-ledger.json` | `b98c1145dd0c22031c5a6d8136b7c22bafc1bf3073dda3ee0b8cf8da6f279271` |
| `03-owner-statement/owner-mohamed-ledger.json` | `7cbe55c7dd61a64c0969cb1866f33b797e507b352ab58bd9cc44b66e7ba0b112` |
| `03-owner-statement/owner-nimco-ledger.json` | `b829718a9fca1fa8e62985147bae5a6a1fa8d023dc67102d3035624c19633acc` |
| `04-trial-balance/books-health-check.json` | `3987b76d898b88c8a4732c2c4a354da3098e015a3dbb7244ba40ca9ef9ca22d0` |
| `04-trial-balance/journal-lines.json` | `df68635abab43ef7486e075b25eb07e9f5e7206a1a7b57e5dd8c5ac373bca50f` |
| `04-trial-balance/trial-balance-2025-02-28.json` | `01c8afcd0ee04c334bcaf8407c98bc65d3d26e325dd3ab429415ebeccb9329bc` |
| `04-trial-balance/trial-balance-2025-03-31.json` | `a600e21d166ee45e8191a75396419f8d71b85bcab846b6604bf8f63379f19921` |
| `05-unit-and-owner-screens/owner-profiles-stored-occupancy.json` | `bb3526d4ce9f7775f22441860a13877f71a3d853dc7163db124a86d5b41232c9` |
| `05-unit-and-owner-screens/units-and-owner-units.json` | `b67d3842c675fea6ff15d70661317e632d17d44a39d6d8b5637993ac57b6fad3` |
| `manifest.json` | `8d6f64ddbacaf4256444dbaefe95c0bfbd9ae3bc9522c343e91725bf5bad2a01` |

During development, a `--from-seed` run on unchanged code also matched a fresh run byte for byte (23/23).

### Mutation 1: one-cent rounding (uncommitted, candidate run `--from-seed golden-master-out/r2-seed`)

`computeFeeAmount` was changed from `Math.round` to `Math.floor`, the same change as revision 1.

```text
$ npm run -s golden-master:compare -- golden-master-out/r2-run-A golden-master-out/r2-mutant-cent
02-payment-allocation/owner-invoices-2025-03.json   DIFFERS
02-payment-allocation/payments.json                 DIFFERS
03-owner-statement/owner-abdirahman-ledger.json     DIFFERS
04-trial-balance/books-health-check.json            DIFFERS
04-trial-balance/journal-lines.json                 DIFFERS
04-trial-balance/trial-balance-2025-03-31.json      DIFFERS
17/23 files identical; 6 differ.        (exit 1)
=== 04-trial-balance/journal-lines.json ===  (- baseline, + candidate)
-   "… | PAYMENT RCP-2025-00098 (FinancialPayment#98) | e349 L3 | 2100 Owner Funds Payable | Dr 0.00 Cr 111.10 | owner=abdirahman.owner@hamarhomes.test unit=Waberi Heights|102 …",
-   "… | PAYMENT RCP-2025-00098 (FinancialPayment#98) | e349 L4 | 4100 Service Fee Income | Dr 0.00 Cr 12.35 | owner=abdirahman.owner@hamarhomes.test …",
+   "… | PAYMENT RCP-2025-00098 (FinancialPayment#98) | e349 L3 | 2100 Owner Funds Payable | Dr 0.00 Cr 111.11 | owner=abdirahman.owner@hamarhomes.test unit=Waberi Heights|102 …",
+   "… | PAYMENT RCP-2025-00098 (FinancialPayment#98) | e349 L4 | 4100 Service Fee Income | Dr 0.00 Cr 12.34 | owner=abdirahman.owner@hamarhomes.test …",
```

The February TB doesn't differ this time. The seed is restored from baseline code, so only fees computed after the seed moved, which is the intended semantics of `--from-seed`.

### Mutation 2: rent credited to the wrong Owner (uncommitted)

`postOwnerRentCollection` was made to pick the earliest Ownership (the ended one) instead of the active one. This is the "picked the closed Mandate" mistake from review §1.2.

```diff
-      isActive: true,
-    orderBy: { startDate: "desc" },
+    orderBy: { startDate: "asc" }, // GATE DEMO: picks the earliest (ended) Ownership = rent to the wrong Owner, NOT to be committed
```

```text
$ npm run -s golden-master:compare -- golden-master-out/r2-run-A golden-master-out/r2-mutant-owner
02-payment-allocation/owner-invoices-2025-03.json   DIFFERS
02-payment-allocation/payments.json                 DIFFERS
02-payment-allocation/transcript.json               DIFFERS
03-owner-statement/owner-abdirahman-ledger.json     DIFFERS
03-owner-statement/owner-fadumo-ledger.json         DIFFERS
03-owner-statement/owner-khadija-ledger.json        DIFFERS
03-owner-statement/owner-nimco-ledger.json          DIFFERS
04-trial-balance/journal-lines.json                 DIFFERS
manifest.json                                       DIFFERS
14/23 files identical; 9 differ.        (exit 1)
=== 04-trial-balance/journal-lines.json ===  (- baseline, + candidate)
-   "2025-03-15T09:00:00.000Z | PAYMENT RCP-2025-00096 (FinancialPayment#96) | e347 L3 | 2100 Owner Funds Payable | Dr 0.00 Cr 180.00 | owner=khadija.owner@hamarhomes.test unit=Hodan Towers|201 …",
+   "2025-03-15T09:00:00.000Z | PAYMENT RCP-2025-00096 (FinancialPayment#96) | e347 L3 | 2100 Owner Funds Payable | Dr 0.00 Cr 180.00 | owner=abdirahman.owner@hamarhomes.test unit=Hodan Towers|201 …",
```

**Both trial balances are identical under this mutation.** The money stays on the same account, which is exactly the blind spot the review named. The journal lines, four Owner statements and the payment detail catch it. Revision 1 would have passed it.

**Reverted** (`git checkout`, tree clean). A `--from-seed` run then compared against run A: **23/23 identical (exit 0)**.

### Test suite

```text
$ npx vitest run        → Test Files 64 passed (64); Tests 702 passed (702)
$ npx tsc --noEmit      → exit 0
$ npm run golden-master:typecheck → exit 0
```

The suite is the original 684 tests, plus 13 pinning tests and 5 canonicaliser tests.

## R2.4 Not done in revision 2 (needs the human: round-2 item H5)

These can't be produced through a handler, and the instruction was not to edit the demo seed:
- **A soft-deleted `UnitFeeSettings`.** No endpoint deletes fee settings.
- **A Unit with no `unitTypeId`** (the null Management Charge rate path).
- **A change of Owner whose new Owner gets a different fee type on the same Unit.** `UnitFeeSettings.unitId` is unique, and fees belong to the Unit, not the Owner.

Also not done:
- cancelling an Owner Invoice payment made from the balance;
- the owner portal (`getPropertyOwnerFinancials`);
- WaafiPay;
- payment cancel and refund;
- the manual `createInvoice`;
- back rent on bulk invoices.

These are review §1.3 items 9 to 12, which carry lower step 8/9 risk.

## Independent re-run of revision 2 by the orchestrator

The orchestrator ran two fresh runs at `820114b` (`orch-r2-1`, `orch-r2-2`). **23/23 files were identical**, compare exited 0, and the `manifest.json` sha256 was `8d6f64ddbacaf4256444dbaefe95c0bfbd9ae3bc9522c343e91725bf5bad2a01`. mongod was stopped afterwards.


---

# Revision 3 (2026-11-06, the remaining gaps for steps 8 and 9)

Revision 3 closes what revision 2 left open for plan steps 8 (Mandate) and 9 (rental fields move). That is the two states that needed a seed edit, which the user approved, plus cancel, refund, WaafiPay, the manual `createInvoice`, back rent and cancelling a balance-paid Owner Invoice payment. It also adds a document-count NOTE to the compare tool and re-proves determinism and failure. Everything above is unchanged and still proves revisions 1 and 2.

**Commits** (`spike/golden-master-harness`, author `abdimalik`, not pushed). The only product-area file changed is the demo seed, together with its test's Unit count.

| Commit | What |
|---|---|
| `dde72a4` | Compare NOTE. `manifest.json` gets `documentCounts` for every collection whose R1 labels appear in the outputs, and `compare` prints the NOTE when they differ. Explanation only: the exit code is unchanged. There is a test, `src/test-support/golden-master-compare.test.ts` (3 tests). |
| `f393025` | Demo seed: Waberi Heights 305 and 306 (R3.1). `demo-company.test.ts` now expects 42 Units. |
| `395f49c` | Harness fidelity fix. The request double gets a `socket` (R3.5). |
| `f6cd859` | Controls C5 (no network, simulated WaafiPay) and C3b (seeded `randomBytes` for one call). Two pinned environment variables (R3.2). |
| `fcbeba7` | Scenario: cancel, refund, WaafiPay callback, manual invoice, back rent, Owner Invoice payment cancel (R3.3). |
| `676528b` | Output `04-trial-balance/cash-and-bank.json` (R3.4). |

## R3.1 Seed additions, and why

Both are added in one block **after the three months of history** (`src/prisma/demo-company.ts`, just before the last month-end), so every existing record keeps its id, its number and its place.

| Addition | Why (ledger review) | Data |
|---|---|---|
| **Waberi Heights 305**: a 4+1 flat whose fee settings were entered and then deleted | §5.4: "a soft-deleted `UnitFeeSettings`". No endpoint deletes fee settings. Step 8 must not copy a deleted row into live Mandate fees (ADR-030 carries the flag). | Ownership Khadija from the 1st of the current month (1 Mar 2025 in the harness). `UnitFeeSettings` PERCENTAGE 10 with `isDeleted: true`. Meters EM-WH-305 and WM-WH-305. Rent 550. |
| **Waberi Heights 306**: a rooftop studio with no Unit Type | §5.5: "a Unit with no `unitTypeId`", the null Management Charge rate path. Step 9 moves `UnitType.serviceChargeRate` and `serviceChargeOverride` to `pm`. | `unitType: "Other"` (what the unit screen stores when no type is chosen), no `unitTypeId`. Ownership Khadija from the same day. No fee settings, no meters. Rent 300. |

**What a demonstrator sees.** Both Units are vacant in the demo, because the leases are created only by the harness scenario. They sort last in every unit list (the last Building, top floor). The Building, Owner and Tenant lists don't change. Two things on screen do change: Waberi Heights shows 14 Units against its static `totalUnits: 12`, and Khadija's profile lists two more Units. `scripts/seed-demo-company.ts` still prints "40 Units", because that file was outside this task's licence (round-2 question 2). The history Owner Invoices (December to February) don't include the Units, which is consistent with Ownerships from 1 March.

**Proof that the edit only appends.** A seed saved at `820114b` (before the edit, 3418 documents) was compared document by document with one saved after it (3423 documents). Unit gained 40 → 42, Ownership 38 → 40 and UnitFeeSettings 38 → 39, all appended at the end. Every other field of every existing document is identical, apart from the fields below, and those differ in exactly the same way between **two seeds saved from the same code** (`r2-seed` against `r3-pre-seed`, both `820114b`):
- bcrypt password salts;
- ids that the stock service generates in JS, and the references to them (new row 15 in `known-bugs-phase0.md`);
- one audit-stamp swap between the first Cash & Bank Account and `BooksSettings` (new row 14).

The February trial balance (`01c8afcd…`) and Mohamed's statement (`7cbe55c7…`) also keep their revision 2 hashes.

## R3.2 Controls added

| # | Control | Why |
|---|---|---|
| C3b | `crypto.randomBytes` from its own seeded stream (`SEEDS.randomBytes`), **only for the duration of one call** (`withSeededRandomBytes`). It is used around the WaafiPay settings save. | The save draws a webhook secret (`randomBytes(24)`, shown in the response as the webhook URL hint) and AES-GCM IVs. Replacing `randomBytes` for the whole process was rejected: the mongodb driver draws session ids from it, and replayed session ids on the shared harness mongod could make the server treat a new write as a retry of an old one. |
| C5 | **No network.** axios (the default instance and every instance created afterwards) and `fetch` are answered in-process. A call to the WaafiPay API host gets the reply the scenario scripted for its `serviceName`, in order, and is recorded. Any other outbound call is refused and recorded. The run fails if anything was refused or a scripted reply was left unused. It is installed before the seed. | The provider is simulated, and nothing leaves the machine. Every run so far reports `simulated provider calls: 4; refused outbound calls: 0`. |
| C1 (extended) | `SMS_CREDENTIALS_KEY` is pinned to a fixed harness-only value. `API_PUBLIC_URL` and `PORT` are unset. | The WaafiPay settings screen refuses to store credentials without the key. The demo Company has no SMS, WhatsApp or e-mail settings, so nothing is sent. The URL hint in the settings response uses `API_PUBLIC_URL` and `PORT`. |

Known callers per random stream so far: `randomInt` is invoice numbers (`generateInvoiceNumber`). `randomUUID` is journal posting keys and custom ledger keys. `Math.random` is the WaafiPay purchase `invoiceId` suffix (`initiatePurchase`, new in this revision), plus anything else that calls it unseen. `randomBytes` is only the WaafiPay settings save. This isn't yet a full static list (ledger review §3).

## R3.3 New scenario steps (all through the real handlers, in-process)

| Step | What | Endpoint (handler) | Output |
|---|---|---|---|
| S07–S10 | Tenants and leases for 305 (from 1 Mar) and 306 (**backdated to 1 Jan**, so January and February are back rent) | `POST /tenants`, `POST /units/:unitId/leases` | `00-setup/actions.json` |
| M (manual) | "New Invoice" for 305: March rent 550 + deposit 550, `allowWaafiPay`. The same period again is refused with 409. | `POST /financial/invoices` (`createInvoice`), `GET /invoices/:id` | `01-invoice-generation/manual-invoice.json` |
| Back rent | 306 is in the bulk selection with `includeBackRent`. The preview shows `HAS_ARREARS` (Jan 300, Feb 300; `arrearsLeaseCount: 1`, and `unpaidDepositCount: 1` for 306's deposit). Bulk creates one invoice, INV-25-3654, for Jan, Feb, Mar + deposit + waste = 1205. 305 is `NO_ACTION`, and auto-generate skips it. | bulk preview / generate | `bulk-preview.json`, `bulk-generate.json` |
| P24 | 306's back-rent invoice paid in full (1205). Khadija is credited 900, fee 0 (no fee settings). | `POST /financial/payments` | `transcript.json`, `payments.json` (`payment-21`) |
| C01–C04 | Cancel P16 by Reversal (Nimco's G01, PERCENTAGE 12): cash, Owner Ledger share and Journal Entry reversed, invoice owing 565.40 again. Then refused cases: again (404), no reason (400 `REASON_REQUIRED`), a WaafiPay payment (409 `GATEWAY_PAYMENT_USE_REFUND`). | `POST /payments/:id/cancel` | `02-payment-allocation/cancellation.json` |
| W01 | WaafiPay settings saved and verified (`API_GETSERVICES`, simulated), deposits into EVC Plus, with a webhook signing secret | `PUT /settings/waafipay` | `waafipay.json` |
| W02–W05 | 305's manual invoice paid online for 1100. The provider answers "awaiting approval" (`PROCESSING`). The **signed authorization webhook** (HMAC-SHA256 of timestamp.eventId.body, as `verifyWaafiPayWebhookSignature` checks) records and allocates the payment: deposit 550, rent 550, **fee 0 because 305's fee settings are deleted**. The same event id again is acknowledged with nothing recorded. The same approval under a new event id finds the payment, and no second one is made. | `POST /invoices/:id/pay-waafi`, `POST /webhooks/waafipay/callback` | `waafipay.json`, `payments.json` (`payment-22`) |
| W06 | Waberi Heights 104 part-paid online, 200 (Abdirahman, PERCENTAGE 10). The provider approves at once. | `POST /invoices/:id/pay-waafi` | `waafipay.json`, `payments.json` (`payment-23`) |
| R01–R02 | Partial refund of W06, 60 of 200 (`API_REVERSAL`, simulated). The payment is REFUNDED and its postings reversed, and **the 140 kept is booked as Other Income**. The refund again is refused (`ALREADY_REFUNDED`). | `POST /payments/:id/refund-waafi` | `waafipay.json` |
| W07–W08 | Transaction status for both references | `GET /invoices/:id/waafi-status/:ref` | `waafipay.json` |
| OI manual | 306 has no rate, so generate skips Khadija (`MISSING_RATES`, "create this invoice manually"). Her March Owner Invoice is created by hand, with 25 typed for 306 and the other lines at their rates (OSC-2025-0018, 315). | `POST /financial/owner-invoices` | `owner-invoices-2025-03.json` |
| OI cancel | Cancel Abdirahman's January Owner Invoice payment, taken from his balance on 12 Feb (400), then again (409) | `POST /owner-invoice-payments/:id/cancel`, `GET …/:id`, `GET /owner-invoices/:id` | `02-payment-allocation/owner-invoice-payment-cancel.json` |

The downstream money effects of every step show in the existing outputs: `payments.json`, `invoices-after.json` (now including `Waberi Heights|306|2025-01`, the back-rent invoice), all six Owner statements, `journal-lines.json`, both trial balances, the health check and the new Cash & Bank output. The back-rent invoice's period starts on 1 January, so the March invoice list (33 rows) and the March invoice details don't include it. That is how the handler filters, recorded as is.

## R3.4 New outputs

| File | Endpoint | Covers |
|---|---|---|
| `01-invoice-generation/manual-invoice.json` | `POST /financial/invoices` (request recorded), the same period again, `GET /invoices/:id` | the manual invoice and its duplicate-period refusal |
| `02-payment-allocation/cancellation.json` | `POST /payments/:id/cancel` | cancel by Reversal and three refusals |
| `02-payment-allocation/waafipay.json` | settings, initiate, webhook, refund and status, plus `providerCalls` (every request the app sent to the simulated WaafiPay API and the reply it got) | the WaafiPay path end to end |
| `02-payment-allocation/owner-invoice-payment-cancel.json` | Owner Invoice payment before and after cancel, the cancel twice, the Owner Invoice after | cancelling a balance-paid Owner Invoice payment |
| `04-trial-balance/cash-and-bank.json` | `GET /financial/accounts`, `GET /financial/accounts/:id` (latest 50 movements) | Cash & Bank balances and movements. Refund, cancel and WaafiPay write here directly, and the TB and journal lines can't see it (fault F1). |

**No mask-register entry was added** (still 4 of 10). The harness's own request inputs (the signature headers and the simulated API key) are recorded raw. They are fixed or derived from fixed inputs.

## R3.5 A harness fidelity fix found on the way

The request double had no `socket`, so `createAuditLogger` threw on `req.socket.remoteAddress`. `PaymentController` logged the error and carried on. `OwnerInvoiceController`'s `audit()` swallowed it and returned null. Either way, the audit row that a real request writes was silently missing, and revision 2's Owner Invoice generate lost its rows this way. The double now has `socket` and `connection` with `127.0.0.1`. AuditLog appears in no output.

## R3.6 Determinism proof

Fresh databases, `676528b`, clean tree (Git Bash, from the worktree root):

```text
$ npm run -s golden-master:run -- --save-seed golden-master-out/r3f-seed --out golden-master-out/r3f-run-A   # 2026-11-06T11:05:54Z – 11:07:57Z
  seeded (56.3s) …; saved seed … (3423 documents, code 676528b)
  engine defaults supplied: 4107 ids, 4976 audit stamps, 49 business 'now' stamps
  wrote 27 outputs + manifest.json (119.6s total)
  simulated provider calls: 4; refused outbound calls: 0
  leak check: no stored Date or ObjectId timestamp falls in the real run window
$ npm run -s golden-master:run -- --out golden-master-out/r3f-run-B                                           # 11:07:57Z – 11:09:48Z
  (same four lines)
$ npm run -s golden-master:compare -- golden-master-out/r3f-run-A golden-master-out/r3f-run-B
28/28 files identical.        (exit 0)
$ npm run -s golden-master:run -- --from-seed golden-master-out/r3f-seed --out golden-master-out/r3f-run-C       # 11:09:50Z – 11:10:30Z
  engine defaults supplied: 726 ids, 953 audit stamps, 49 business 'now' stamps
$ npm run -s golden-master:compare -- golden-master-out/r3f-run-A golden-master-out/r3f-run-C
28/28 files identical.        (exit 0)
```

**28 files (27 outputs + `manifest.json`). The `manifest.json` sha256 is `37de1812717bf761b0e78972bcea129d0afbde315d96f0d132a8cb4f7d5be918` in run A, run B and the restored run C.** Before `676528b` added the Cash & Bank output, the same proof at `fcbeba7` gave 27/27 identical over three runs (manifest `21bd10e4…`). Six more unchanged-code runs from that seed were also identical; they came from an attempt where the fault script failed to apply (`golden-master-out/r3-faults-noop.log`).

| File | sha256 (run A = run B = run C) |
|---|---|
| `00-setup/actions.json` | `e1c45390bd223e697e162912f7d67a8c872e3e2e8f1dab44ee39503a03ada252` |
| `01-invoice-generation/auto-generate.json` | `3ae65786743663466f8efdb8cf986533e4db2ec08446d70308e0fc0fbdde049a` |
| `01-invoice-generation/bulk-generate.json` | `310dbef58c54a1fce1d054ea198d5704b0cff1db7fe68980b16968b853fb5ac5` |
| `01-invoice-generation/bulk-preview.json` | `613019bd5d1ac9d0f4a7873c9d71a938d09c960f76743a5b80ce44c66d6d3acf` |
| `01-invoice-generation/invoice-details-2025-03.json` | `77074ecd36bf7aae6c94ecf71fa43641618e442f6e2be04b7114538bdac864b9` |
| `01-invoice-generation/invoice-list-2025-03.json` | `14ccd6ccb2c64b2f827c195c74046e123d8769d4a4ad1a9395a270f03dfed9b0` |
| `01-invoice-generation/manual-invoice.json` | `c23b686d02d8471f92c2f0e097f2501009ea0d81ae08e09741629d1deb10aae1` |
| `02-payment-allocation/cancellation.json` | `28b1274af3e8b268fdd483d892c8e5a4047cc8501ec3becd437a559c8099f9a3` |
| `02-payment-allocation/invoices-after.json` | `9a34ab7cc9b92e22c7a915d73bf6e6398bc0f57ebb75ce0de0973bb0177391c9` |
| `02-payment-allocation/owner-invoice-payment-cancel.json` | `40f25f7d2e1c7513644f9f154433c644570a594286d27759e1f1e7691ec4c8a0` |
| `02-payment-allocation/owner-invoices-2025-03.json` | `7d2f798a35a3b4de7d874a3d0d807a6ec40d8385032b90423cb2485fe18be4c7` |
| `02-payment-allocation/payments.json` | `cd9e4d1fe3881be3518d55bdcc3ab3e6f74230c72972415d0067ca281d15fe32` |
| `02-payment-allocation/transcript.json` | `8cbe34b0ca486c0cbed2b3337af067cbec0622215c09e95d3b6f13003f2f01c2` |
| `02-payment-allocation/waafipay.json` | `5a8c5608c6cc9d8da1851280211a1b5f776b1e863333253bc9751440a6a83cb0` |
| `03-owner-statement/owner-abdikarim-ledger.json` | `4f7a1f4df429759877a1373fe735595a9e8747ca4545223f65e1afb1c6408a40` |
| `03-owner-statement/owner-abdirahman-ledger.json` | `403411b5ffaec3d5848a4636b2a0c6f584ea3894910591c112c9672cd406127c` |
| `03-owner-statement/owner-fadumo-ledger.json` | `29343f937528da8d057891a9a7ba616a7fc6ffc48650fccb953eef01a763fa33` |
| `03-owner-statement/owner-khadija-ledger.json` | `c5ac03c68bde897464722821210e2d3c18598f05793c0a7606535ee772a3c5ca` |
| `03-owner-statement/owner-mohamed-ledger.json` | `7cbe55c7dd61a64c0969cb1866f33b797e507b352ab58bd9cc44b66e7ba0b112` |
| `03-owner-statement/owner-nimco-ledger.json` | `78c316c1b5f7fb80d2555b54f604abbb1ccb969072640e31e91f13d887630a96` |
| `04-trial-balance/books-health-check.json` | `0ed6f9d0ab43cb4f33985a53f1d9ae43792f7b62613f06901687d6c7c92192b4` |
| `04-trial-balance/cash-and-bank.json` | `1244896408e8f60e2b7223074d4579959188d074158d64b992d6e34c279796f2` |
| `04-trial-balance/journal-lines.json` | `bbbcdcd7352a03fe4b4802d7eb359af7b3d121d07afee03e6e04f2a19912c32b` |
| `04-trial-balance/trial-balance-2025-02-28.json` | `01c8afcd0ee04c334bcaf8407c98bc65d3d26e325dd3ab429415ebeccb9329bc` |
| `04-trial-balance/trial-balance-2025-03-31.json` | `7d38b336778c6da7adf11d154b8bed518ef711af721f1bb69856d4a73734adeb` |
| `05-unit-and-owner-screens/owner-profiles-stored-occupancy.json` | `91aafa9d9144bbc70dce256bfa568c5f6259e09e7eb5f897ae64fc50b807483c` |
| `05-unit-and-owner-screens/units-and-owner-units.json` | `5148a1b2121df583a3ce668706aaef4c04572fa8267746c14f77918b85cf6668` |
| `manifest.json` | `37de1812717bf761b0e78972bcea129d0afbde315d96f0d132a8cb4f7d5be918` |

## R3.7 Failure proof: five faults that steps 8 and 9 could plausibly cause

Each fault is a one- or two-line, **uncommitted** change to product code, in a different newly covered path. Each was applied, run as a candidate (`--from-seed golden-master-out/r3f-seed`), compared with run A, and reverted with `git checkout -- src/services`. After each revert, `git status` showed a clean tree. Log: `golden-master-out/r3-final.log`. Compare reports: `golden-master-out/r3f-F<n>.compare.txt`.

| Fault | Path | Plausible step 8/9 cause | Caught? | Files that differ | Files that would **not** have caught it |
|---|---|---|---|---|---|
| **F1**: the refund takes the whole payment out of Cash & Bank, not the refunded amount (`refundPaymentInBooks`, `amount: payment.amount`) | refund | Reversal re-derived from the stored payment instead of the refund request | **Yes** (exit 1) | `books-health-check.json`, `cash-and-bank.json` | **Both trial balances, journal lines, every Owner statement, payments, invoices-after, waafipay.json.** The journal reversal is unchanged; only the cash movement is wrong. Before `676528b`, the health check alone caught it. |
| **F2**: the WaafiPay callback allocates against the tenant's oldest invoice, not the one paid (`finalizeWaafiPayTransaction`) | WaafiPay allocation | The invoice resolved by tenant (or Person) instead of the transaction's invoice | **Yes** | `invoices-after.json`, `payments.json`, `waafipay.json` | Trial balances, journal lines, Owner statements, health check. The payment is later refunded, which reverses its postings, and journal lines carry no invoice dimension. |
| **F3**: back rent attributed by period, so the invoice's rent side is the Owner who held the Unit at the period start (`syncInvoiceBooks`) | back rent | Step 8's Mandate lookup "covering the invoice period" | **Yes** | `journal-lines.json`, `trial-balance-2025-03-31.json` | **The TB's net per account** (Rent Income and Uncollected Owner Rent each move 900 on both sides; only `totalDebit`/`totalCredit` differ), payments, Owner statements, health check. |
| **F4**: a soft-deleted fee setting is picked up (the fee lookup loses `isDeleted: false`) | the new soft-deleted `UnitFeeSettings` (305) | The Mandate backfill or fee read ignores ADR-030's deleted flag | **Yes** | `owner-invoices-2025-03.json`, `payments.json`, `owner-khadija-ledger.json`, `books-health-check.json`, `journal-lines.json`, `trial-balance-2025-03-31.json`, `manifest.json` (**NOTE fires**) | Cash & Bank, waafipay.json, invoices-after |
| **F5**: WaafiPay finalize loses its idempotency guards, so the re-sent approval records a **second** payment | WaafiPay callback | A repointed lookup no longer finds the existing payment | **Yes** | 11 files: cancellation, invoices-after, owner-invoices, payments, waafipay, Khadija's statement, health check, cash-and-bank, journal lines, March TB, manifest (**NOTE fires**) | the February TB, the other Owners' statements, the unit screens |

After the five reverts, a candidate run from the same seed against run A:

```text
$ npm run -s golden-master:compare -- golden-master-out/r3f-run-A golden-master-out/r3f-reverted
28/28 files identical.        (exit 0)
```

**Excerpts** (`- baseline`, `+ candidate`):

```text
F1  04-trial-balance/cash-and-bank.json
            "code": "EVC",
-           "balance": 25044.59,
+           "balance": 24904.59,
              "description": "WaafiPay refund RCP-2025-00112",
-             "amount": 60,
+             "amount": 200,
    04-trial-balance/books-health-check.json
-       "mismatches": 0,
+       "mismatches": 1,
            "key": "cash:Account#4",  "label": "Cash & Bank: EVC Plus",
-           "difference": 0,   "expected": 25044.59,
+           "difference": 140, "expected": 24904.59,

F2  02-payment-allocation/payments.json (payment-23, the WaafiPay payment on Waberi Heights 104)
-           "billedAmount": 320,
+           "billedAmount": 640,
-           "paymentMonth": "2025-03",
-           "paymentPeriod": "2025-03-01 – 2025-03-31",
+           "paymentMonth": "2024-12",
+           "paymentPeriod": "2024-12-01 – 2024-12-31",

F3  04-trial-balance/journal-lines.json
-   "… | INVOICE INV-25-3654 (Invoice#118) | e334 L1 | 2110 Uncollected Owner Rent | Dr 0.00 Cr 900.00 | owner=khadija.owner@hamarhomes.test unit=Waberi Heights|306 …",
+   "… | INVOICE INV-25-3654 (Invoice#118) | e334 L1 | 4000 Rent Income | Dr 0.00 Cr 900.00 | unit=Waberi Heights|306 …",
-   "… | PAYMENT RCP-2025-00110 (FinancialPayment#110) | e367 L2 | 2110 Uncollected Owner Rent | Dr 900.00 Cr 0.00 | owner=khadija… unit=Waberi Heights|306 …",
+   "… | PAYMENT RCP-2025-00110 (FinancialPayment#110) | e367 L2 | 4000 Rent Income | Dr 900.00 Cr 0.00 | owner=khadija… unit=Waberi Heights|306 …",
    04-trial-balance/trial-balance-2025-03-31.json
            "name": "Rent Income",
-           "totalCredit": 3850,  "totalDebit": 0
+           "totalCredit": 4750,  "totalDebit": 900

F4  02-payment-allocation/payments.json (payment-22, the WaafiPay payment on Waberi Heights 305)
-             "feesTotal": 0,   "netAmount": 550,
+             "feesTotal": 55,  "netAmount": 495,
    04-trial-balance/journal-lines.json
+   "… | PAYMENT RCP-2025-00111 (FinancialPayment#111) | e369 L4 | 4100 Service Fee Income | Dr 0.00 Cr 55.00 | owner=khadija.owner@hamarhomes.test unit=Waberi Heights|305 …",
    NOTE: document count changed: OwnerLedgerTransaction 224 -> 225; R1 id labels are creation ordinals, so every later id label shifts and the diff will look much larger than the change

F5  04-trial-balance/journal-lines.json
+   "… | PAYMENT RCP-2025-00112 (FinancialPayment#112) | e370 L0 | ---- EVC Plus | Dr 1100.00 Cr 0.00 | unit=Waberi Heights|305 …",
    02-payment-allocation/waafipay.json (every later label shifts by one)
-             "financialPaymentId": "FinancialPayment#112",
+             "financialPaymentId": "FinancialPayment#113",
    NOTE: document count changed: AccountTransaction 197 -> 198, FinancialPayment 112 -> 113, JournalEntry 379 -> 380, OwnerLedgerTransaction 224 -> 225; R1 id labels are creation ordinals, so every later id label shifts and the diff will look much larger than the change
```

The NOTE is printed after the sha256 table and again before the summary. It never changes the exit code: F4 and F5 exit 1 because the files differ.

**What the faults teach about the outputs.** No single output catches all five. The March trial balance catches F3, F4 and F5, F3 only through its gross totals. Journal lines catch F3, F4 and F5. The health check catches F1, F4 and F5. `payments.json` catches F2, F4 and F5. So the gate depends on the whole set, and no output should be dropped to make a diff smaller.

## R3.8 Tests and type check

```text
$ npx vitest run                  → Test Files 65 passed (65); Tests 705 passed (705)
$ npx tsc --noEmit                → exit 0
$ npm run golden-master:typecheck → exit 0
```

Revision 2 had 64 files and 702 tests. Revision 3 adds the 3 compare-NOTE tests. `demo-company.test.ts` now expects 42 Units and passes; its month-end books checks cover the new block, because the block runs before the last month-end. mongod was stopped afterwards (`golden-master:mongo -- down`).

## R3.9 Pinned behaviour that is now visible

These were added to `docs/known-bugs-phase0.md`:
- **Row 11** (new): a partial WaafiPay refund reverses the whole payment. The invoice is owing in full again, the Owner loses the credit, and the 140 kept becomes the Company's Other Income.
- **Row 12** (M5): cancelling a balance-paid Owner Invoice payment deletes its Owner Ledger row and rewrites the running balances. No reversal row is added.
- **Row 13** (M6): back rent for months before the Owner held the Unit is posted to, and collected for, the current Owner.
- **Rows 14 and 15** (nondeterminism): a background catch-up started by a read, and stock ids generated in JS. Both are harmless to the outputs today.

Rows 9 and 10 cite revision 2 labels. The known-bugs file now says which ones moved: every March invoice number moves one invoice later, because the manual invoice takes the first draw of the invoice-number stream.

## R3.10 Remaining gaps

- **The owner portal** (`getPropertyOwnerFinancials`, review §1.3 item 10) and a **utility-only invoice** are not covered.
- **A change of Owner whose new Owner gets a different fee type on the same Unit** is still impossible: `UnitFeeSettings.unitId` is unique.
- **Seed-time money on the new Units.** 305 and 306 carry no seed-time payments (they are vacant in the demo), so the soft-deleted fee and the missing type meet money only in the scenario. Under `--from-seed`, the Phase 0 backfill sees them as data, and candidate code is exercised on them afterwards. That is the intended order.
- **The WaafiPay legacy callback** (`?token=`, `handleLegacyCallback`) and the refund webhook (`event: "refund"`) are not exercised. The admin refund endpoint and the HPP authorization webhook are.
- **M1 (unchecked webhook amount) isn't probed.** The simulated webhook sends the transaction's own amount. A mismatched amount would pin M1, but entangles the gate with a Tier 2 fix.
- **The Cash & Bank output** shows each account's latest 50 movements, ordered by `createdAt` alone. That is unique in the harness thanks to C4's ticking clock, but could tie at the rehearsal (known bug 5 pattern). No register entry for now.
- **Stamps not controlled** (known-bugs rows 14 and 15): not visible in any output today.

## Questions for round 2

1. **A soft-deleted `UnitFeeSettings` reads as fee 0 on the fee-settings screen, and as `feeSettings: null` on the Owner statement**, the same as "no fee settings" (306). Is "deleted means no fee" the rule the Mandate must keep (ADR-030 carries the flag), or should the Mandate keep the deleted fee as history?
2. **Seed licence.** The demo seed's test (`demo-company.test.ts`, the Unit count) had to change with the seed. `scripts/seed-demo-company.ts` still prints "40 Units", and Waberi Heights' static `totalUnits` says 12. May the CLI line and that field be corrected? The second is a change to an existing seed record.
3. **The document counts in `manifest.json`** cover only the collections the outputs reference. A candidate that adds or loses a document there now fails the gate through the manifest even if no other output changes. That is a small strengthening, beyond "explanation only". Keep it, or move the counts to a file the compare tool reads but doesn't gate on?
4. **Row 11, the partial refund.** Is the kept part meant to be Company income, or should it stay against the invoice and the Owner? The gate pins today's behaviour either way.
5. **Should the scenario probe M1** with a webhook whose amount differs from the transaction's? It is cheap, but the output would change when Tier 2 fixes M1.

## Revision 3: the orchestrator's independent re-run (2026-11-06)

I ran these myself, at `676528b`, with script `orch-r3.sh` in the scratchpad.

- **Two fresh runs.** `orch-r3-1` (run with `--save-seed`) against `orch-r3-2`: **28/28 identical, compare exit 0.** The manifest sha256 is `37de1812717bf761b0e78972bcea129d0afbde315d96f0d132a8cb4f7d5be918`, the same as the agent's runs A, B and C.
- **My own fault, different from F1–F5.**
  - The change: in `services/financial/payment-delete.service.ts`, payment cancel always skips the Invoice recompute (`skipInvoiceRecompute: true`).
  - The result: compare **exit 1**. Four files differ: `cancellation.json`, `invoices-after.json`, `payments.json` and `books-health-check.json`. The cancelled payment's Invoice no longer returns to OVERDUE with balance 565.40.
- **Reverted** with `git checkout -- src/services`, which left a clean tree. A `--from-seed` run against `orch-r3-1` then gave **28/28 identical, exit 0**.
- **Checks:** vitest 65 files and 705 tests passed; `golden-master:typecheck` passed.
- **Seed diff (820114b..HEAD):** only additions to `demo-company.ts` (two comment lines were reworded), plus the 40 → 42 Unit count in its test.
