# The dormant-machinery inventory

**Date:** 2026-11-07 · **Brief 11, section 10** · **Source of the list:** `docs/decisions/ADR-049-no-production-re-baseline.md` §2 (D1–D16) · **Code read on:** `sukaan-api` `origin/spike/b9-integration` (`4c4008d`) and `spike/three-lines-base` (`9043585`), read-only.

**Why this file exists.** There is no production, so sixteen pieces of machinery built to protect production data have come off the path (ADR-049). None is deleted. The client's spreadsheets will be imported one day, and on that day somebody must find this list and not rediscover it. Each entry below says what the thing does, with its files; why it is not needed on an empty database; **the exact condition that brings it back**; how long bringing it back takes, with the basis for the number; and what must be done on that day, in order.

**Nothing in this file changes anything.** Part B surveys what an empty database makes simpler; those are candidates for a later decision, after the owner has tested, not changes.

## The three triggers (ADR-049, used throughout)

| Trigger | Fires the first time… |
|---|---|
| **T-IMPORT** | real data (the client's spreadsheets, or any export of the predecessor system's database) is imported into a database this system serves |
| **T-UPGRADE** | this system is deployed to a machine or database that already holds records written by an earlier build of this system (the first upgrade of a live installation) |
| **T-OBJECTS** | a bucket this system serves holds objects uploaded under the old `public-read` code (only possible if the predecessor's uploads are migrated in) |

A trigger is a fact about the world, not a date. The person who imports, upgrades or migrates is the person who must open this file.

## How the time estimates are made

Every dormant item is **already written and tested**; what reactivation costs is operator time (setting variables, running scripts, reading output) plus the review the item's own rules demand (a ledger acceptance, a second person's sign-off). Where an estimate rests on a number already written down elsewhere (a release condition, an engineer-day table), it says where. "Hours" are one operator's working hours; "days" are engineer-days. None of the numbers includes waiting for the owner.

---

## Part A. The sixteen dormant items

### D1. The cutoff instant T and the release window start W

**What it does.** `src/config/uniqueness-cutoff.ts` (141 lines) reads two environment variables, `UNIQUENESS_CUTOFF` (T) and `RELEASE_WINDOW_START` (W), and refuses rather than defaults: `parseUniquenessCutoff` and `parseReleaseWindowStart` demand an ISO 8601 instant with an explicit zone; `assertCutoffNotInFuture` (release condition RC3) refuses a T later than now; `assertCutoffNotBeforeReleaseWindow` (round 4 Q4-6) and `assertCutoffNotAfterReleaseWindowStart` (ledger review, brief 6) together force **T = W to the millisecond**. T is the lower bound of the partial unique indexes in D2 (`createdAt >= T`): documents created before T may hold duplicates and are left alone; documents from T onward may not. Its only consumers are `scripts/indexes-up.ts` and the golden-master hook `scripts/golden-master/hooks/indexes-up.ts` (which takes `GM_UNIQUENESS_CUTOFF`, or places T one millisecond after the newest seeded `FinancialPayment`). The operator's procedure is `BASELINE-CUTOVER-plan.md` §7.1: one recorded instant, two `export` lines, the second copied from the first.

**Why it is not needed now.** T partitions history from the future. On a fresh database there is no history: every document will be created after any T chosen before the first write, so the partition divides nothing. Round 4's reason for W (payment entry paused during a release window so that no receipt falls between the old generator and the new index) assumes a running system with payment entry to pause.

**Reactivates on:** **T-IMPORT** or **T-UPGRADE**. At T-IMPORT the imported rows carry their own `createdAt` values (or none, see D6 R3), and the import may hold duplicates that customers already hold, so T must be chosen later than the last imported duplicate. At T-UPGRADE there is a live system with a release window to open.

**Time to reactivate:** **about one hour** of operator time once D3 has produced `lastDupCreatedAt`. Basis: the code is in place and tested (RC3, Q4-6 and the T = W edge each have red/green tests on `spike/tier2-release-checks`, `TIER-2-deltas.md` A-3); the work is choosing one instant, recording it, exporting two variables and reading the script's report.

**On that day, in order:**
1. Run D3 (the duplicate survey) and take its `lastDupCreatedAt` per Company; take the latest.
2. Choose T: later than that instant, and equal to the moment the release window opens (D8). Write it into the release record (plan §7.1's `RELEASE_WINDOW_START = ____`).
3. Only after that instant has passed: `export RELEASE_WINDOW_START=<instant>` and `export UNIQUENESS_CUTOFF="$RELEASE_WINDOW_START"` in the shell that will run the index step.
4. Run D2 in `--dry-run`, then for real.
5. Keep the instant: every later run of `indexes-up` must receive the same two values, or it reports `CONFLICT` and stops the deploy (plan §7.1 "Every later deploy").

### D2. The partial unique indexes and the index script

**What it does.** `src/lib/partial-unique-indexes.ts` (219 lines) declares two indexes that `schema.prisma` cannot (Prisma declares no partial index for MongoDB; `db push` leaves partial indexes alone but drops every other index it does not know about, `UNIQUE-INDEX-cutover-check.md` §4):

| Index name (Prisma's own, so P2002 handling keeps working) | Key | Filter | Fix |
|---|---|---|---|
| `FinancialPayment_companyId_gatewayReference_key` | `{companyId, gatewayReference}` | `gatewayReference: {$type: "string"}` **and** `createdAt >= T` | M1: one WaafiPay transaction gives at most one payment |
| `FinancialPayment_companyId_receiptNumber_key` | `{companyId, receiptNumber}` | `createdAt >= T` | M2: no two receipts of a Company share a number |

`applyPartialUniqueIndexes` is idempotent and all-or-nothing: it checks every index first (same name must match exactly → `EXISTS`; a different definition or a non-partial index on the same key → `CONFLICT`; duplicate groups among the covered documents → `DUPLICATES`, refused) and only then creates, dropping what it created if a later create fails (`DROPPED`). `dropPartialUniqueIndexes` is the reverse step. `scripts/indexes-up.ts` (115 lines) is the operator's entry: it refuses (exit 2, nothing changed) without an explicit `DATABASE_URL` (it does not read `.env`), without `--confirm-database <name>` equal to the database in that URL, and without valid T and W (D1); it fails (exit 1) on `CONFLICT` or `DUPLICATES`; `--dry-run` checks and creates nothing; `--down` drops only these two indexes and needs no T. The golden-master hook `scripts/golden-master/hooks/indexes-up.ts` runs the same `applyPartialUniqueIndexes` inside the harness after the seed is restored, through Prisma's `$runCommandRaw`. `BASELINE-CUTOVER-plan.md` §7.1 puts the script between `prisma db push` and the restart.

**Why it is not needed now.** The *by-cutoff* part exists because historical rows may hold duplicate receipt numbers (count+1 races; a deposit settlement giving every Invoice it covers the same number, `M2-M3-historical-survey.md`) that customers hold on paper and that must never be renumbered. An empty database holds none. (The `$type: "string"` half of the M1 filter is a different matter: `gatewayReference` is optional, so without it a MongoDB unique index would treat every missing value as one null and refuse the second manual payment. That part is not dormant; see B1.)

**Reactivates on:** **T-IMPORT** (imported rows may hold duplicate receipt numbers or repeated gateway references) or **T-UPGRADE** (a live database whose indexes must be inventoried before any push, D11).

**Time to reactivate:** **one to two hours** on the day, once D1 and D3 are done. Basis: the script's own run is seconds; the hour is reading the dry-run report, resolving any `CONFLICT` by hand (the script never drops an index it did not just create), and the post-restart checks in plan §7.6 (`getIndexes()`, a test payment above the floor, a refused duplicate insert).

**On that day, in order:**
1. D11 first: list every index on every collection, so the push drops nothing by surprise.
2. `prisma db push` (new collections and declared uniques).
3. With D1's two variables set: `npx ts-node -r tsconfig-paths/register scripts/indexes-up.ts --confirm-database <db> --dry-run`. Every index must read `WOULD_CREATE` or `EXISTS`.
4. The same without `--dry-run`. Expect `CREATED`.
5. Restart the API; run plan §7.6's four checks.
6. Record the two instants in the release record for every later deploy.

### D3. The A3/A4 duplicate survey

**What it does.** The read-only queries of `M2-M3-historical-survey.md` ("Ready-to-run read-only queries") and `BASELINE-CUTOVER-plan.md` §2 rows A3 and A4: group `FinancialPayment` by `{companyId, receiptNumber}` with more than one row, and per Company report the groups, the rows involved, first and last duplicate `createdAt`, how many groups span several Invoices (deposit settlement), how many fall within one day (races), the highest numeric receipt sequence per Company per year prefix, and rows whose `createdAt` is missing or not a Date; and per Company per year, how many `INV-YY-NNNN` numbers are used out of 10,000. The same duplicate detection is built into D2 (`duplicatesCovered` is what produces the `DUPLICATES` refusal), and `UNIQUE-INDEX-cutover-check.md` §3 has a full survey script (`collectionExists`, `dupGroups`, `nullKeyDocs`, `indexesPresent`) for the eleven declared uniques. Only aggregates come back; no id or name leaves the data.

**Why it is not needed now.** It counts duplicates in historical data. There is none to count.

**Reactivates on:** **T-IMPORT**, run on the imported data **before** the receipt index (D2) is built; it is what gives D1 its `lastDupCreatedAt` and D6 its register.

**Time to reactivate:** **two to four hours.** Basis: the queries are written; the time is running them against the imported collections, pasting aggregates, and writing the duplicate register (D6 R1). It grows if the import's `createdAt` values are missing or strings (D6 R3), which the survey itself reports.

**On that day, in order:**
1. Import into the target database; do not start the API against it yet.
2. Run the `FinancialPayment` grouping and the `INV-YY-` count queries; run the §3 survey script for the declared uniques.
3. Record counts and dates per Company; take `lastDupCreatedAt` for D1.
4. Write the register (D6 R1).
5. Only then D4, D5, then D1 and D2.

### D4. The counter-floor survey

**What it does.** `scripts/counter-floor-survey.ts` (117 lines) and `src/lib/counter-floor-survey.ts` (213 lines). M2 and M3 create each Company's `DocumentNumberCounter` on first use, starting at a **floor**: the highest number already issued in the counter's format (`receiptNumberFloor`, `invoiceNumberFloor` in `src/services/financial/account-ledger.service.ts`, the lazy floor of round 4 Q4-3). A mistyped historical number (`RCP-2025-40000` against 600 receipts) would set a floor far above reality. The survey derives every floor exactly as the code would, prints it beside the Company's counts and flags any floor `> 2 × count + 10` (`FLOOR_FACTOR`, `FLOOR_SLACK`; decision R5-A3-1). It exits 1 while a flagged floor has no reviewed entry in an explanations file (`--explanations <file.json>`: Company id, kind, period, the exact floor, a reason, a reviewer; kept off the repository), so the release waits. It refuses without an explicit `DATABASE_URL` and `--confirm-database`. Read-only. The ledger's release condition 5 (`TIER-2-deltas.md`, "Ledger review: C5 and A-3") adds: each explanation is accepted by the human, not by the operator who ran the survey, and the file's sha256 and the explained rows are recorded in the release record; its recommendation adds: flag any invoice floor above 0, because nothing before M3 ever issued a six-digit `INV-YY-NNNNNN`.

**Why it is not needed now.** On a fresh database every floor is 0 and every count is 0; the survey prints no rows and exits 0. Round 4's Q4-7 ("all three surveys close before release, condition 5 not waivable") protected a release onto data with issued numbers.

**Reactivates on:** **T-IMPORT**: the floors are set from the imported receipts and invoices, and an imported typo is exactly what the bound catches.

**Time to reactivate:** **half a day to one day.** Basis: the run is minutes; the time is in the review each flagged floor demands (investigate, explain, have a second person accept, record the sha256). A clean import with no flags is an hour. A spreadsheet import with hand-typed receipt numbers should expect flags.

**On that day, in order:**
1. After D3, before D2: run the survey with `--confirm-database`.
2. For each flagged floor, find the cause in the imported data. Fix the import if the number is a transcription error; otherwise write a reviewed explanation.
3. The owner, not the operator, accepts each explanation.
4. Re-run until exit 0. Record the explanations file's sha256 and the explained rows (kind, year, floor; no ids).
5. Check the invoice floors: any value above 0 is imported or typed, never generated.

### D5. The gateway-overpayment survey (A7, R5-A2-2)

**What it does.** `scripts/gateway-overpayment-survey.ts` (111 lines) and `src/services/financial/gateway-overpayment-survey.ts` (242 lines, with `.test.ts` and `.mongo.test.ts`). It applies the payment-split report's own selection and arithmetic (`charges.ts`: `invoiceChargeAmounts`, `allocatePaymentsChronologically`, `overpaidCharges`, `classifySplitProblem`) to every Invoice with at least one gateway (WaafiPay) payment and prints, per Company, two counts that are never added: `OVER_TOTAL` (total paid above total billed: a true gateway overpayment, expected and listed until settled) and `RENT_OVER_WITHIN_TOTAL` (rent paid above rent billed inside a total that is within billed: the pre-C5 defect that credited an Owner rent the tenant never owed). It also gives R5-A2-2's own count (`rentOverGateway`, with the rent paid over) and `overTotalWithinOver`. Exit 0 means it ran: it is a count for the release decision, not a gate (plan §2 A7: "twelve is a correction exercise; four hundred is a conversation with the client"). Read-only; refuses without explicit `DATABASE_URL` and `--confirm-database`.

**Why it is not needed now.** It counts Invoices already in the pre-C5 state. None exist until real Invoices with real gateway payments do.

**Reactivates on:** **T-IMPORT**, and only materially if the import carries gateway payments (`FinancialPayment.gatewayReference`). A spreadsheet import with no WaafiPay references returns zero in a minute; the survey should still be run, so the zero is recorded rather than assumed.

**Time to reactivate:** **one hour** to run and record; the follow-up (clearing each `RENT_OVER_WITHIN_TOTAL` with "Fix split", and the Owner conversation if the number is large) is sized by the count, not by this inventory.

**On that day, in order:**
1. Run in the same session as D3 and D4, before any release that turns C5 on against the data.
2. Paste back the summary line and each COMPANY line's numbers only (no Company ids, no Invoice numbers), as plan §2 requires.
3. Give the two counts to the owner separately; he decides the release with them in hand.

### D6. The data remediation operation

**What it does.** `BASELINE-CUTOVER-plan.md` §4 and ADR-037 §3, as its own reversible operation before any code change: **R1** the duplicate register (`docs/findings/M2-duplicate-register.md`, counts and dates per pseudonymous Company; the id-level list kept off the repository; **no receipt is ever renumbered**, because customers hold them); **R2** seeding the receipt counters at the floors (superseded in mechanism by the lazy floor of Q4-3, which derives the floor at first use, so R2 is now "check the floors by D4" rather than "insert counter documents"); **R3** recording `createdAt` escapes (missing, or stored as a string: they fall outside the partial filter and outside any later check, so they are listed, not fixed); **R4** re-running D3 afterwards and expecting the same groups.

**Why it is not needed now.** It documents and leaves alone duplicates that exist. None exist.

**Reactivates on:** **T-IMPORT.**

**Time to reactivate:** **half a day.** Basis: it is documentation (R1) and one re-run (R4) around D3 and D4; the mechanical part (R2) no longer exists as an insert.

**On that day, in order:**
1. R1 from D3's output.
2. R3: list every imported `FinancialPayment` whose `createdAt` is missing or not a Date; decide with the owner whether the import sets `createdAt` (preferred, so the rows are governed by T) or leaves them recorded as escapes.
3. D4 (the floors, replacing R2).
4. R4: D3 again; same groups, floors in place.

### D7. The anonymisation procedure, the anonymiser, and ADR-038's domain report

**What it does.** `docs/plans/ANONYMISATION-procedure.md` (§1 roles and where the raw copy may live; §2 the steps P, C, A, E, D, R: pre-flight, copy, anonymise on an isolated host, export only the anonymised copy, destroy the raw copy, audit record in `PHASE-0-anonymisation-log.md`; §3 the field register; §4 rules that preserve golden-master and backfill behaviour, including email equality and placeholder class; §5 the verification checklist; §6 a **pseudocode sketch** of `Backend/scripts/anonymise-snapshot.ts`, **not written as code**; §8 the one-snapshot rule). ADR-039 approves the defaults: the HMAC key is destroyed at the end of the run with no escrow, so no second snapshot can ever be joined to the first; the archive lives until cutover plus 30 days; it restores only to a cloud replica set, never a laptop. ADR-038's domain report is one aggregate query, Owner User emails grouped by domain, from which the owner marks fabricated domains; ADR-022 and ADR-024's "placeholder" rule then means "on a marked domain". The step 5 backfill (`scripts/phase0-step5-person-up.ts`) already carries the fallback: with no domain marked, Persons whose email came from an owner login are flagged `emailNeedsReview`.

**Why it is not needed now.** There is no production snapshot to anonymise, and the golden master's baseline is the demo seed run (ADR-049 V10, U1). Round 2's Q4 (operator) and Q5 (law, client contracts) gated a snapshot that will not be taken.

**Reactivates on:** **the first time a golden-master run or any test is to be made on a copy of real data**, at or after T-IMPORT. ADR-038's domain report reactivates **at T-IMPORT itself**, on the imported owner emails, before the ADR-022/ADR-024 linking in step 5 is trusted on them. Round 2's Q5 (which data-protection law applies; whether the client's contracts permit testing use) returns at the same moment as a real question about the import, not about a snapshot.

**Time to reactivate:** **three to five engineer-days for the anonymiser, plus one day for the procedure's first run; one hour for the domain report.** Basis: the anonymiser exists only as the §6 sketch over a §3 register of roughly three hundred lines, in the raw-driver script style of `dedupe-units.ts`, with the §5 checklist (residual-value scan, pattern scan over every string leaf, shape and count census, behaviour sign-off) to pass before export. Writing and proving that is new code, not a rerun. The procedure's run (copy, anonymise, verify, export, destroy, log) is a day on an isolated host. The domain report is one aggregation.

**On that day, in order:**
1. At T-IMPORT: run the domain report on the imported owner emails; the owner marks the fabricated domains; record them where ADR-038 says, then let step 5's linking read the list.
2. Before any test on real data: answer Q5 (law, contracts) as a real question; appoint the operator (Q4).
3. Write `anonymise-snapshot.ts` from §6 against §3; add `--check-register` and `--dry-run`; prove §5 on a sample.
4. Run §2 P → C → A → E → D → R. Destroy the key. Log the run.
5. Remember ADR-039 §8: this is the one snapshot; a second is a clean break that redoes every comparison.

### D8. The release window

**What it does.** `BASELINE-CUTOVER-plan.md` §7 (and D1 of its §3): the operational window during which payment entry is paused, `db push` and `indexes-up` run, the API restarts, and the four §7.6 checks pass; W is the instant it opens, and T equals it.

**Why it is not needed now.** A window pauses live users. There are none.

**Reactivates on:** **T-UPGRADE.**

**Time to reactivate:** **a day of preparation and a window of two to three hours.** Basis: the plan's own sequence (§7 items 1–6) and the fact that D1, D2 and D11 are inside the window; the preparation is agreeing the instant with the client, D12's rehearsal, and writing the instant down beforehand.

**On that day, in order:**
1. Agree the instant with the client; not the 1st to the 3rd of a month (D12).
2. Rehearse on a copy (D12).
3. Open the window: pause payment entry; record the real opening minute as W (the planned one if it slipped is never used).
4. D11, `db push`, D2, restart, §7.6 checks.
5. Close the window; D10's bake begins.

### D9. The ACL-change script for already-public objects

**What it does.** `scripts/b9-ac-private-acl-batch.ts` (107 lines) and `src/lib/private-acl-plan.ts` (104 lines, pure, tested with mocked S3). For every `Document` row in scope that is not yet private, it (1) `PutObjectAcl private` on the object at `Document.url`; (2) with `--rekey`, copies the object to a filename-free private key and repoints the row; (3) sets `Document.visibility = "PRIVATE"` so every reader signs the URL through core `documentReadUrl`; (4) with `--rekey --delete-old`, deletes the old key only after the row points at the new one. Scopes: `title` (default: `TITLE_*` Documents plus any Document a `TitleEvidence` row points at), `sales` (adds `SALES_*`), `all-but-public-types` (everything but `LOGO`). It **defaults to a dry run**, acts only with both `--apply` and `--confirm-bucket <name>` equal to `DO_SPACES_BUCKET`, flips the ACL before updating the row (a failure part-way leaves a dead link, never a public object marked private), skips with a reason (already private; `fallback://` rows; URLs outside the configured bucket; objects shared with an out-of-scope row, which a human decides), re-keys a shared object never, and writes plan and results as JSON with `--out`. There is deliberately no rollback flag (`b9/AC-report.md` §7). R7-AC-4 approved: dry run as a runbook step after the bucket is confirmed; `--apply`, `--rekey` and `--delete-old` as three separate approvals.

**Why it is not needed now.** New title-evidence uploads are already private with signed URLs (ADR-049 U9, `spike/b9-ac-private-acl`). Nothing public exists to flip until old objects are brought in.

**Reactivates on:** **T-OBJECTS.** Also to be run (expect "nothing to do") when the bucket this system will serve is chosen, as gate item 9's re-worded check (ADR-049 U10).

**Time to reactivate:** **one day for Document rows**, the script's scope as written. Basis: `b9/AC-report.md` §10, "Executing it with the human: ACL flip first, verify, then rekey, verify, then delete old; CDN purge" = 1.0 engineer-day. Extending the script past Document rows (`Tenant.photoUrl`, `Person.photoUrl`, `Building.imageUrl`, `Unit.imageUrl`, company application files, shared keys under `companies/{type}/{companyId}.ext`) is a further 2.0 days in the same table, and belongs to F1 (Phase 1, ADR-047(b)), not to this item.

**On that day, in order:**
1. Confirm the bucket name and check its anonymous listing.
2. Dry run per scope; read the skip reasons; decide each "shared with an out-of-scope Document" by hand.
3. Approval one: `--apply --confirm-bucket <bucket>` (ACL flip only). Verify a sample of URLs now return 403 anonymously and sign correctly in the app.
4. Approval two: `--rekey`. Verify the rows point at filename-free keys.
5. Approval three: `--rekey --delete-old`.
6. If a CDN fronts the bucket, purge it: cached public copies outlive the ACL.

### D10. The Tier 1 bake log and "live only when observed from outside"

**What it does.** `docs/plans/TIER-1-bake-log.md`: §0 facts before the deploy (URLs, pm2 id, checkout HEAD, date, who; two empty test Companies and a non-staff admin so no probe touches client data); §1 before-probes proving S1, S2 and S4 still open from outside; §2 the deploy record; §3 after-probes (S1a/b, S2-0/a/b/c, S4a/b), each observed refusal starting that fix's clock; §4 three working days of daily checks; §5 rollback. The principle: a fix counts as live only when its refusal is observed from outside, by a probe that was seen to pass before. The status generator reads §3's table to say how many fixes are live.

**Why it is not needed now.** It was written for a hot-fix deploy to the predecessor's server (`release/tier1-live` on `aebf690`). There is no deploy, so no probe and no clock.

**Reactivates on:** **T-UPGRADE**, re-pointed at this system's own URL. (The first deploy of this system is a first install, not an upgrade; the log's §1 "prove it is still open" half has nothing to prove then. The §3 half, observing the refusals once, is cheap insurance on any first deploy, but ADR-049 names T-UPGRADE and this inventory follows it.)

**Time to reactivate:** **one hour to re-point the template; then three working days of bake by definition, with about an hour of probes per day.** Basis: ADR-017 §2's three working days; the §3 table's eight probes.

**On that day, in order:**
1. Fill §0 with this system's URLs and process facts; create the two empty test Companies.
2. Run §1 before the deploy (on an upgrade, these prove the old build's behaviour, whatever it is).
3. Deploy (D8); run §3; the bake clock is the latest of S1a, S2a and S4a.
4. §4 daily for three working days; a rollback fails the bake and restarts the clock.

### D11. Surveys A1–A2 and the full index inventory

**What it does.** `BASELINE-CUTOVER-plan.md` §0 item 5 and §2 rows A1–A2: before any `prisma db push` on a database with records, list every index on every collection (`db.getCollectionNames()` then `getIndexes()`, names and keys only), because `db push` **drops every non-partial index it does not know about, silently** (`UNIQUE-INDEX-cutover-check.md` §4, proven locally). Any hand-made index found is moved into `schema.prisma`, made partial, or accepted as dropped (decision D4 of plan §3, default: into the schema). A1 (the server's `git log -1`, `git status`, `pm2 jlist`) establishes the real starting point of the running code.

**Why it is not needed now.** On a fresh database every index comes from `db push` or from this system's own scripts; nothing exists to lose.

**Reactivates on:** **T-UPGRADE.**

**Time to reactivate:** **one to two hours.** Basis: one script loop over collections and a comparison against `schema.prisma`'s declared indexes and the two partial ones (D2) and step 5's two partial ones (`core_persons_userId_unique`, `core_persons_companySelf_unique`).

**On that day, in order:**
1. Record the running build (A1 equivalent: the deployed commit and process).
2. List every index on every collection; diff against what the schema and the scripts would create.
3. For each extra index: schema, partial, or accept the drop, written down.
4. Only then `db push` (D8 step 4).

### D12. "One cutover, rehearsed first", the emergency-fix log, and the month-end blackout

**What it does.** ADR-017 §3–4 (now void as written, principle dormant): an upgrade reaches the live system as one cutover after a rehearsal on a copy; only emergency fixes land in between, each logged with date and reason in `docs/plans/PHASE-0-emergency-log.md` (not yet created) with the baseline recaptured before and after. ADR-036 and `BASELINE-CUTOVER-plan.md` 1.7: no deploy day between the 1st and the 3rd of a month, when Run-now invoicing may be writing (ADR-049 V18 returns here).

**Why it is not needed now.** All three protect running users and a month-end run that happens on a live system.

**Reactivates on:** **T-UPGRADE.**

**Time to reactivate:** **one day for the rehearsal; nothing for the two rules.** Basis: a rehearsal is one full run of the upgrade (D11, `db push`, D2, the Phase 0 step scripts that apply, restart, golden master) on a restored copy of the live database (D13), which is a working day; the blackout and the log are rules to follow, not work.

**On that day, in order:**
1. Pick a date outside the 1st–3rd.
2. Restore a copy (D13); run the whole upgrade on it; run the golden master and the health check against it.
3. Create `PHASE-0-emergency-log.md` if any fix must ship outside the cutover; recapture before and after.
4. Cut over once (D8).

### D13. ADR-021's restore-from-backup rehearsal for the collection rename

**What it does.** ADR-021 keeps every existing collection name through Phase 0 and allows the rename to `<area>_<snake_case_plural>` as the first commit of Phase 1 only if three conditions hold: nothing outside the repository reads collection names; the four maintenance scripts change in the same commit; **a full restore-from-backup rehearsal passes with the renames applied**.

**Why it is not needed now.** The first two conditions are trivially true of a system nobody else reads and that has no production. The third needs a backup of a live database to restore; there is none.

**Reactivates on:** **T-UPGRADE**, and only if the Phase 1 rename is actually taken.

**Time to reactivate:** **half a day to a day.** Basis: take a backup, restore it to a disposable replica set, apply the renames, start the API and run the golden master and the books health check against it.

**On that day, in order:**
1. Confirm the first two conditions in writing (they stop being trivial the day anything outside the repository reads a collection).
2. Backup; restore to a disposable replica set; apply the rename commit; run the app, the golden master and the health check.
3. Record the pass in the ADR before the rename ships.

### D14. Step 9's cached-count report against real counts

**What it does.** ADR-040 H10 and `PHASE-0-plan.md` step 9: every cached count on the rental profile (the occupancy caches, `totalUnits` and the like) is checked against its real count before and after the move, and **disagreements are reported, not corrected**. The seed already shows one (Waberi Heights stores `totalUnits: 12` against 42 real Units; known-bugs row 16). The check itself is part of step 9 (Brief 11 section 7, `spike/b11-s7-step9`) and runs now on the seed (ADR-049 U5).

**Why it is not needed now.** Against the seed the report is a seed fact. Its purpose against real data, telling the client which of their cached numbers had drifted before anyone reads them, has no real data to serve.

**Reactivates on:** **T-IMPORT.**

**Time to reactivate:** **one hour to run and write up; the disagreements are the client's to read.** Basis: the step 9 scripts print the report; the import adds nothing to build.

**On that day, in order:**
1. After the import, before step 9's move if it has not yet run on that database (on a database created after step 9 has landed, the fields are already on the profile and the "before" is the import itself): run the cached-count report.
2. Hand the disagreements to the client as a list; correct nothing.
3. After the move (if applicable), run it again; the two reports must agree with each other.

### D15. P2-1 acceptance criterion 4's "dedicated P2-1 snapshot"

**What it does.** `PHASE-2-prerequisites.md` criteria 4 and 6: the books health check through the new ports gives the same result as before on a dedicated snapshot; catch-up (`previewBooksCatchUp` from the Company's first activity, with every one of the 16 document types pending), opening balances at several start dates, the analysis views and the supplier-utility re-post give the same output through the new ports as before, on the same snapshot. The criterion already names the alternative now in use: the demo seed plus fixtures covering every document type (Brief 11 section 6).

**Why it is not needed now.** There is no production to snapshot, and ADR-039's one Phase 0 snapshot would in any case have been destroyed 30 days after a cutover that will not happen.

**Reactivates on:** **T-IMPORT**, and it needs D7 first: a copy of real data for testing is an anonymised copy or none.

**Time to reactivate:** **one to two days.** Basis: a day to run criteria 4 and 6 on the anonymised copy if section 6 leaves its comparisons scripted (the pending-document list, opening lines, source links and party names, per the criterion), two if they must be re-assembled.

**On that day, in order:**
1. D7 (anonymised copy).
2. Run the health check, catch-up, opening balances, analysis views and re-post through the ports and through the pre-P2-1 code on the same copy; compare.
3. Record the comparison with P2-1's acceptance evidence.

### D16. The deploy workflows stay disabled

**What it does.** `sukaan-api` `.github/workflows/deploy.yml` ("Deploy server to DigitalOcean": on push to `main`, SSH as root to `secrets.DO_HOST`, `cd /root/server-skyproperty`, `git pull --ff-only origin main`, `bash scripts/deploy.sh`) and the matching `sukaan-web` workflow; `scripts/deploy.sh` (44 lines: pull, `npm ci`, `validate-database-url.js`, `prisma generate`, `prisma db push`, build, `pm2 restart property-server`). Both point at the predecessor's server, and neither has a step for D2's index script or a route for its three variables (`DATABASE_URL`, `UNIQUENESS_CUTOFF`, `RELEASE_WINDOW_START`; plan §7.1 and brief 9 R-13 b, open). R5-D-3 and runbook step 9: keep them disabled at GitHub. This is hygiene, not a gate.

**Why it is not needed now.** There is no target to deploy to, and the target these files name belongs to someone else's system.

**Reactivates on:** **a deploy target chosen on purpose** (not one of the three triggers; the owner's decision).

**Time to reactivate:** **one to two days** to write a deploy for the new target; **an hour** to re-enable a workflow once it exists. Basis: the existing script is the predecessor's path, process name and `.env` location throughout, and the open R-13 b question (how the index step gets its variables in an automated deploy) has to be answered in the new script.

**On that day, in order:**
1. Decide the target (host, database, bucket) and who holds its secrets.
2. Write the deploy for it, with the index step between `db push` and restart and the three variables routed explicitly (never read from `.env` by the index script, which refuses to).
3. Dry-run the index step against the target before the first real run.
4. Re-enable the workflow; D10's bake on the first deploy if the owner wants it.

---

## Part B. What the empty-database assumption simplifies (survey only; nothing changed)

Each row names a thing that is now simpler than it was designed to be, says in what way, and says what would have to be checked before anyone acted on it. **None of these is a change.** They are candidates for a decision after the owner has tested.

| # | What | Designed for | Simpler now because | Before acting, check |
|---|---|---|---|---|
| B1 | **The M2 receipt index** `FinancialPayment_companyId_receiptNumber_key` (D2) | Partial by `createdAt >= T`, created by a raw script, so historical duplicates are tolerated | With no history, a plain unique on `{companyId, receiptNumber}` is buildable. `receiptNumber` is a required `String`, so it could even be an `@@unique` in `schema.prisma` created by `db push`, like `OwnerInvoicePayment_companyId_receiptNumber_key` already is. That would retire T and W for this index | (a) An `@@unique` and the partial index **must not coexist** (every later push fails, `UNIQUE-INDEX-cutover-check.md` §4); the move is one or the other. (b) The golden-master seed (`t2-seed`) must hold no duplicate receipt numbers: the harness hook places T after the newest seeded payment, which hides any seed duplicate; a `--dry-run` with T set to the epoch would show them. (c) The day T-IMPORT comes, a schema `@@unique` cannot be made partial without removing it from the schema again: the import then needs D1–D3 back and the schema line out. The inventory records this trade; it does not take it |
| B2 | **The M1 gateway index** `FinancialPayment_companyId_gatewayReference_key` (D2) | Partial by `createdAt >= T` **and** `gatewayReference: {$type: "string"}` | Only the cutoff half is dormant. The `$type` half is structural: `gatewayReference` is optional and a MongoDB unique index treats every missing value as one null | It can **never** be an `@@unique` in the schema. The raw index script stays for this one whatever happens to B1, so retiring `indexes-up.ts` is not on the table; only its T/W refusals (`assertCutoffNotInFuture`, `assertCutoffNotBeforeReleaseWindow`, `assertCutoffNotAfterReleaseWindowStart`, `parseReleaseWindowStart`) could go, and D1 says why they should not |
| B3 | **`indexes-up` in `deploy.sh`** (plan §7.1; D16) | A step between `db push` and restart that needs three explicitly routed variables | On a first install the index step runs once against an empty database; T = W = any instant before the first write satisfies every refusal | The step must still exist for B2's index; the R-13 b routing question is unchanged |
| B4 | **The counter floors** `receiptNumberFloor` and `invoiceNumberFloor` (D4) | Derive the start of each Company's counter from issued numbers, with a survey and a bound to catch typos | On an empty database both return 0, the survey prints nothing, and release condition 5 is met vacuously | No code change is implied: the lazy floor is also what makes a later import safe (a counter created after the import starts above the imported maximum). Leave it |
| B5 | **The Phase 0 step backfills** 3–7 (`scripts/p0-step3-property-up.ts`, `p0-step4-address-up.ts`, `phase0-step5-person-up.ts`, `phase0-step6-ownership-up.ts`, `phase0-step7-unit-history-up.ts`) | Additive, safe to re-run, "already linked" rows skipped, soft-deleted rows counted separately (ADR-030), dry runs on production first, logs with personal data kept off the repository | On an empty database every one is a no-op after `db push`: no Building to give a Property, no Tenant to give a Person. The "dry-run on production, then real" operational step disappears, and step 5's `PHASE0_LOG_DIR` logs hold no real personal data | The code stays load-bearing: the golden-master harness runs every backfill on `t2-seed` (`GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts`), and the demo seed is pre-step data. Only the **operational** half simplifies |
| B6 | **Step 8's Mandate backfill** (one open Mandate per undeleted Unit; one closed Mandate per past ownership period with `fees_are_assumed: true`; `origin: backfill` / `backfill_assumed`; `periodApportionment: whole_period`) | A census of real Units whose fee history is not fully recorded | With no Units, `backfill_assumed` and `fees_are_assumed` can arise only from the seed; the reported counts are seed facts, as the gate table now says. The partial unique "one active Mandate per Unit" is partial by state (`effectiveTo: null` or equivalent), not by cutoff, so it is **not** dormant and must stay | Same as B5: the harness and the demo seed exercise it |
| B7 | **Steps 11 and 12's backfills** (MANAGER `StaffAssignment` → Role Assignment; a PM Entitlement per active Company dated from its creation) | Real Companies with real managers | No rows to backfill on an empty database; every Company and Entitlement will be created by the application from day one | Harness and seed still need them |
| B8 | **Step 13's clean-up drops** (old address, rental and identity fields; the moved document link) | Each drop in its own revertible commit, golden master unchanged after every drop, because real data could be lost | No data can be lost; the drops are schema hygiene | The golden-master gate stays: it is about behaviour, not data (U1) |
| B9 | **The eleven declared uniques** of `UNIQUE-INDEX-cutover-check.md` §1 | "Build as-is with `db push` **provided** the survey shows `collectionExists: false`" | The proviso is met by construction; there is no survey to run (D11 returns only at T-UPGRADE) | Nothing |
| B10 | **The pre-`aebf690` migration scripts** (`migrate-owner-ledger-types.ts`, `migrate-books-chart-of-accounts.ts`, `migrate-business-type-to-pm.ts`, `migrate-units-of-measure-and-stock-batches.ts`, `open-shop-product-stock-batches.ts`, `backfill-warehouse-kind-and-retail-stock.ts`, `dedupe-units.ts`, `sync-invoice-schedules.js`; `backfill-staff-assignments.ts` is already a no-op) | Bring a database written by older code up to the current schema; plan §2 A6 asked whether they had ever run on production | None needs to run on a database that no older code ever wrote. `migrate-owner-ledger-types.ts`'s own comment ("after it has run on every environment, the legacy `DEPOSIT`/`WITHDRAWAL` enum values can be removed from `schema.prisma`") is now true vacuously | A spreadsheet import must write current-shape rows, or these scripts become import tools; decide that at T-IMPORT. Removing legacy enum values is a schema change under the golden master and the architecture test, not a tidy-up |
| B11 | **The import itself at T-IMPORT** | Not designed; the predecessor's `copyData.js` (deleted from `sukaan-api`, still in the predecessor's history with its credentials, ADR-049 U13) was the only data-moving code | An import written for this system can set `createdAt`, write current-shape rows and go through the application's own services, so D3–D6 find nothing and B10 stays unused | This is the one new piece of work T-IMPORT needs that no dormant item covers; it should be written with D1–D7 open on the desk |
| B12 | **Seed and demo guards** (`seed-demo-company.ts` refuses a non-local database and "the production host in `server/.env`"; `upgrade-xamar-demo.ts` refuses the database named `skyproperty` as "the production database") | The predecessor's production host and database name | The guards still work (they refuse anything non-local), but the names they protect are the predecessor's | Leave them; a guard that refuses too much costs nothing. When this system has a real database, its name goes into the guard |
| B13 | **`validate-database-url.js` and `deploy.sh`** | `/root/server-skyproperty/.env`, pm2 `property-server`, `git pull origin main` | Not used by anything on this system; D16 | Rewritten, not edited, when a target exists |
| B14 | **The golden-master `indexes-up` hook** (`scripts/golden-master/hooks/indexes-up.ts`) | A stand-in for the release's index step inside the harness, T one millisecond after the newest seeded payment | Unaffected: the harness seed is history to the hook, so it still needs a T. It is only simpler if B1 is taken, in which case the hook creates one index, not two | See B1 (b) |
| B15 | **Gate item 7's disposable replica set** | A cloud replica set to restore the snapshot into | Met by the local `mongod` every golden-master run already starts (gate table, ADR-049) | Nothing |
| B16 | **ADR-038's `emailNeedsReview` fallback in step 5** | Real owner emails typed by staff on invented domains | On the seed and on any data this system creates, emails come from the application's own validation; the fallback flags nothing | Returns with D7 at T-IMPORT |

### What Part B does not say

It does not say which of B1–B16 to take. B1 is the only one that would remove code from the path, and it carries a cost at T-IMPORT that D1–D3 exist to pay. The rest are operational simplifications that need no code change, or things that stay exactly as they are because the harness and the demo seed exercise them. The decision belongs after the owner's testing, with this table in front of whoever makes it.

---

## Index: trigger → items

| Trigger | Items, in the order they run on the day |
|---|---|
| **T-IMPORT** | D3 → D6 (R1, R3) → D4 → D5 → D1 → D2 → D6 (R4); D7's domain report at the import; D14 after it; D7's anonymiser and D15 before any test on a copy of the real data |
| **T-UPGRADE** | D12 (date, rehearsal) → D13 (the copy) → D8 opens → D11 → `db push` → D1 → D2 → restart → D10's bake; D8 closes |
| **T-OBJECTS** | D9, three approvals |
| **a chosen deploy target** | D16 |
