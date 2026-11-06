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

