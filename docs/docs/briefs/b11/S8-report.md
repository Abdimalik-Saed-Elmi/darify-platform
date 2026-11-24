# Brief 11, section 8 — step 8, the Management Mandate: report

**Date:** 2026-11-09. **Model:** Fable, one section agent, no subagents. **Branch:** `spike/b11-s8-step8` from `9043585`, worktree `C:\dev\sukaan-wt\b11-s8`, scripts in `C:\dev\sukaan-wt\.b11-s8-scripts\` (port 27188 only, dbpath `.mongo-b11-s8`). **Commits:** c1 `b978867` (the byte-for-byte import), c2 `f2bc481` (the Mandate), then the six ledger-review fixes `aa837b8` … `8cd581e` (§8). Nothing merged, nothing on `main`, no force-push, no stash, no secrets.

## 0. What was built, in one paragraph

A pm model `ManagementMandate` (collection `pm_management_mandates`) mirrors a Unit's Ownership rows: one Mandate per Ownership (open while it is active, soft-deleted when it is), plus the Company's own Mandate over every span no Ownership covers, the last of which is the open one when no Owner is active. `UnitFeeSettings` lost its unique `unitId` and gained `mandateId`; the row a Unit charges today keeps its id and `updatedAt` and follows the open Mandate, a closing Mandate keeps the terms it held frozen on itself (`closedFeeTerms`, a field, never a copied row), a soft-deleted row stays as history and charges nothing. A change of Owner through the core Ownership service closes and opens Mandates in the same transaction through a core observer registry (core publishes, pm subscribes; core still imports nothing from pm). `origin`, `feesAreAssumed` (the plan's `fees_are_assumed`) and `periodApportionment` are on the Mandate, backfilled as the plan says. The partial unique index `one_active_mandate_per_unit` is raw (Prisma cannot declare one). `ownersForPeriod` from b9 is the only apportionment implementation and the backfill itself uses it to find the unowned spans.

## 1. The backfill counts (the seed, `t2-seed`, through the cumulative hook `scripts/phase0-through-step8.ts`)

From the hook's output in the golden-master run (`.b11-s8-scripts/gm/c2-build.log`, lines 26–33):

| Count | Live | Deleted |
|---|---|---|
| Units | 42 | 0 |
| Mandates written | 42 | 0 |
| open | 42 | 0 |
| closed | 0 | 0 |
| `origin: RECORDED` | 0 | 0 |
| `origin: BACKFILL` | 40 | 0 |
| `origin: BACKFILL_ASSUMED` | 2 (Bakara Plaza G03 and G04, the Company's Units with no Owner) | 0 |
| `fees_are_assumed: true` | 0 | 0 |
| `fees_are_assumed: false` | 42 | 0 |
| `periodApportionment` | WHOLE_PERIOD 42, PRO_RATA 0 | |
| fee rows given a Mandate | 38 | 1 (Waberi Heights 305's soft-deleted row, kept as history, charges nothing) |
| closed Mandates given frozen terms (`closedFeeTerms`) | 0 | |
| Unit Events before → after | 72 → 72 | |
| step 7 Unit History mismatches before → after | 0 → 0 | |

Why there is no closed Mandate and no assumed fee on the seed: the seed holds 40 Ownerships, all active, none ended, none deleted (`t2-seed/collections/Ownership.ejson`), and no Lease that starts before its Unit's Ownership. So the backfill has no past ownership period to close. The closed-Mandate path (`BACKFILL` closed with `fees_are_assumed: true` and today's terms frozen on it; `BACKFILL_ASSUMED` closed for a Company span before the first Owner) is exercised by `src/areas/pm/mandate/mandate.mongo.test.ts` ("backfills a Unit that has no Mandates yet") against the live mongod, and by the pure plan tests. The scenario then creates three more Mandates (S01, S02, S03: `RECORDED`, `fees_are_assumed: false`), closing three; those are after the hook and are in the outputs the golden master compares.

Counts that exclude a category: none. Deleted Units: 0 on the seed; a deleted Unit keeps the Mandates that mirror its Ownerships and gets no Company Mandate (plan step 8: every Unit *that hasn't been deleted* gets an open Mandate).

## 2. The behaviour proof

1. **The fee comes from the Mandate active at payment time (known-bugs row 9).** `src/services/owner-ledger.service.ts` `postOwnerRentCollection` now calls `feeSettingsForUnit(tx, unitId, companyId)` (`src/areas/pm/mandate/mandate.service.ts`): the open Mandate of the Unit, then its live fee row. The Owner credited is still the active Ownership at payment time, read in the same function as before; M6 (P09, P19) and M10 (P07, P20, P21) are reproduced, not fixed. Golden master: **31/31 identical** (`gm/c2-frozen2`, run on the exact tree committed as `f2bc481`; slot 2; hook output lines 26–33 of `c2-frozen2.log`). Two earlier runs on this branch: `c2-build` 25/31 (the copied-row design, §2.5; not committed) and `c2-frozen` failed at S03 on a `Prisma.JsonNull` write for a closing Mandate with no terms (fixed by writing no sentinel: the field stays the schema's null).
2. **`whole_period` reproduces today's attribution.** Nothing in the money path apportions a period in Phase 0 except the Management Charge draft (`owner-invoice.service.ts` `unitsHeldOnFirstDay`, "held on the first day"), which is `WHOLE_PERIOD` by definition and is unchanged. The Mandate's setting is read there: a `PRO_RATA` Mandate makes the draft refuse (`ProRataNotSupportedError`) instead of billing whole in silence. Every Mandate the backfill and the scenario write is `WHOLE_PERIOD`, so the golden master cannot see the guard.
3. **The `pro_rata` path exists, and nothing sets it.** `rentPeriodOwners(db, { unitId, companyId, period })` reads the open Mandate's setting and calls core's `ownersForPeriod` with it, for both modes, returning the exact weights (`PeriodOwnersResult`). No seed, backfill, screen or endpoint writes `PRO_RATA`; the mongo test flips it by hand to prove the other branch is taken by the same function, and the pure test shows the split month: WHOLE_PERIOD gives February wholly to the seller holding the 1st, PRO_RATA gives 10/28 and 18/28.
4. **One active Mandate per Unit.** `src/areas/pm/mandate/mandate-index.ts` creates `{ unitId: 1 }` unique with `partialFilterExpression { isActive: true, isDeleted: false }`; the mongo test inserts a second active Mandate and gets the unique-constraint refusal, and a closed one is accepted. The up script creates the index before writing, so a data fault that would plan two open Mandates fails that Unit instead of writing both.
5. **A change of Owner closes the Mandate and opens a new one.** Proved end to end through `openOwnership` in the mongo test: A's Mandate ends on the new start date, B's opens `RECORDED`, the live fee row keeps its id and `updatedAt` and moves to B's Mandate, A's Mandate holds `closedFeeTerms` = the 10% it had, and the Unit still has exactly one fee row. In the golden master this happens three times (S01, S02, S03).
   - **A first design copied the live row onto the closing Mandate.** That run (`gm/c2-build`) came back 25/31: the two copies made at S01 and S02 consumed two ids from the harness's main id sequence, and WaafiPay gateway references embed that sequence (`INV-00000e61-…` became `INV-00000e63-…` in `payments.json`, `invoices-after.json`, `waafipay.json`, `waafipay-m1-probes.json`, `posting-failures.json`, plus the `UnitFeeSettings` count in `manifest.json`); no amount, Owner or fee moved. Hook-time inserts use the harness's side range and do not shift anything; exercise-time inserts into a collection the seed holds do. The closed Mandate's terms are therefore a field on the Mandate (an update, no id), which is also the more honest record: frozen history on the record it belongs to, never editable through the fee-settings screen. The copy design is not in any commit.
6. **Mandate Unit Events must not change the Unit History screen.** No Unit Event is written for a Mandate (CONTEXT.md's "Mandate began" event is not built this run; see RUN-DECISIONS). The up script checks the Unit Event count and step 7's rows-vs-events comparison before and after: 72 → 72, mismatches 0 → 0.
7. **Associations never read the Mandate.** No assoc code is on `9043585`; `rentPeriodOwners` and the Mandate are pm-only, and the schema comment on the Mandate says so. The ADR-046 closure in §4 removes the fallback that would have crossed.
8. **Soft-deleted fee settings (ADR-040 H6).** Kept under the open Mandate with `fees_are_assumed: false`; `feeSettingsForUnit` returns null for them, so the Payment takes no fee; the screens' `feeSettings` reads filter them out as before. Mongo test "charges nothing on a soft-deleted fee row".
9. **The frozen responses (ADR-018).** `GET/PUT /units/:unitId/fee-settings` return the row through `feeSettingsResponseShim`, which removes `mandateId` and nothing else; the three list screens (`UnitAssignmentController`, `OwnerFinanceController`, `OwnerProfileController`) read `Unit.feeSettings` (now a list) with `ACTIVE_MANDATE_FEE_ROW_WHERE` and `take: 1`, and map `[0]` exactly as they mapped the single row.

## 3. Money paths touched (for the ledger reviewer)

| Path | Change | Output that would move if wrong |
|---|---|---|
| `src/services/owner-ledger.service.ts` `postOwnerRentCollection` | the fee row lookup only: `tx.unitFeeSettings.findFirst({ unitId, companyId, isDeleted: false })` → `feeSettingsForUnit` (open Mandate's live row). Owner resolution, idempotency, rounding, posting order untouched | payments.json, owner ledgers, journal lines, trial balance |
| `src/services/owner-invoice/owner-invoice.service.ts` `unitsHeldOnFirstDay` | one read of open `PRO_RATA` Mandates; refuses the draft if any. No change to the held-on-the-1st rule | owner invoices (unchanged: no PRO_RATA Mandate exists) |
| `src/areas/pm/mandate/mandate.service.ts` | new: `syncMandatesForUnit` writes Mandates, freezes a closing Mandate's terms, and re-points fee rows; `rentPeriodOwners` computes weights (posts nothing) | none today; the fee row's identity (id, updatedAt) is preserved on every move; no fee row is ever created or deleted by it |
| `src/prisma/demo-company.ts` | the two `unitFeeSettings.create` calls go through `createFeeSettingsUnderMandate` (same values; the deleted row stays deleted) | a fresh seed only; the golden master restores `t2-seed` |
| The three books unit tests (`rent-postings`, `books-catch-up`, `opening-balances`) | fixture only: a `managementMandate` row and `mandateId` on the fee row | n/a |

Not touched: Unit rent fields, `Unit.status`, `serviceChargeOverride`, `UnitType.serviceChargeRate` (owned by me, left where it is: nothing in step 8 needs it to move, and step 9 reads it), `rent-postings.service.ts`, `payment-split.service.ts`, `books-catch-up.service.ts`.

## 4. The gates and the overlap check

| Gate | c1 `b978867` | c2 `f2bc481` |
|---|---|---|
| Golden master vs `base-steps`, hook `phase0-through-step8.ts`, copy of `t2-seed`, port 27188 | n/a (no model yet; hook is step 7's) | **31/31 identical** (`gm/c2-frozen2`, run on the exact tree committed as `f2bc481`; slot 2; hook output lines 26–33 of `c2-frozen2.log`). Two earlier runs on this branch: `c2-build` 25/31 (the copied-row design, §2.5; not committed) and `c2-frozen` failed at S03 on a `Prisma.JsonNull` write for a closing Mandate with no terms (fixed by writing no sentinel: the field stays the schema's null) |
| tsc (`src`) | 0 errors | 0 errors |
| tsc (`scripts/tsconfig.phase0.json`) | 0 errors | 0 errors |
| Architecture test | 2 files, 55/55 | 2 files, 55/55; mapped files 333 → 338 (pm 86 → 90, core 27 → 28), unmapped unchanged at 147; no allowlist change in either direction |
| `src/areas` suites (pure rules, single-writer, unit history) | 76/76 | 92 passed, 8 skipped (the Mandate mongo suite, skipped without the URL) |
| `src/services/books`, `owner-invoice`, `owner-ledger` suites | — | 21 files, 226/226 |
| NUL scan | clean | clean |

Mongo suites, run live against the 27188 mongod (verified serving `C:\dev\sukaan-wt\.mongo-b11-s8`, pid 11688) with `TIER2_INDEX_TEST_URL`, `TITLE_TEST_URL` and `ASSOC_MONGO_TEST_URL` (`b11_s8_assoc_test`) all set, one process per suite:

| Suite | Result | Skipped |
|---|---|---|
| `src/areas/pm/mandate/mandate.mongo.test.ts` (new; index refusal, change of Owner through `openOwnership`, frozen terms, H6, both apportionment modes, up then down) | 8/8 | 0 |
| `src/lib/counter-floor-survey.mongo.test.ts` | 4/4 | 0 |
| `src/lib/partial-unique-indexes.mongo.test.ts` | 22/22 | 0 |
| `src/services/financial/gateway-overpayment-survey.mongo.test.ts` | 3/3 | 0 |

`9043585` has no suite behind `TITLE_TEST_URL` or `ASSOC_MONGO_TEST_URL`; both were set anyway.

**Overlap check** (`git merge-tree --write-tree`, no merge performed) against the tips at the time of the final commit:

| Against | Tip | Result | Files both sides changed |
|---|---|---|---|
| section 5, `spike/b11-s5-kernel` | `a94f403` (5 commits) | **clean**, no conflict | `prisma/schema.prisma`, `src/architecture/area-register.ts` (different regions) |
| section 7, `spike/b11-s7-step9` | `834ce40` (2 commits) | **2 conflicts**, both adjacent insertions | `prisma/schema.prisma`, `src/architecture/area-register.ts`, `src/controller/admin/owner/UnitAssignmentController.ts` (the controller auto-merges) |

The two conflicts with section 7, from `git merge-tree --write-tree f2bc481 spike/b11-s7-step9` (tree `2613396`):
1. `prisma/schema.prisma` at the end of the file: section 8 appended b9's `// ===== brief 8 section B =====` block with `enum PeriodApportionment` (lines 3877–3891 of the merged file); section 7 appended its `model RentalProfile` block at the same anchor (3892–3922). Both insertions are wanted; resolution is to keep both, in either order (Prisma does not care). Nothing on `9043585` was edited by both.
2. `src/architecture/area-register.ts` after the `UnitFeeSettings` entry: section 8 changed that entry's note and inserted `ManagementMandate` below it; section 7 inserted `RentalProfile` below the unchanged entry. Resolution: section 8's `UnitFeeSettings` line, then both new entries.
`UnitAssignmentController.ts` auto-merges: section 8 touches the three `feeSettings` nested selects and the three `mapFeeSettings(...[0])` reads; section 7 touches other lines of the same file. Neither section edits the other's fields. The shared-files table in the contract did not list `OwnerProfileController.ts`; section 7's tip does not touch it, so no conflict there yet.

## 5. ADR-046 gap closure (draft; the orchestrator applies it)

Append to `docs/decisions/ADR-046-owner-money-policy-and-period-apportionment.md`:

> **Amendment (Brief 11 section 8, 2026-11-09; round 7 R7-0a). The named gap is closed: there is no fallback.**
>
> Round 7 changed the default: a Management Mandate is an agreement between an Owner and the manager and governs rent; an Association's levy is between the Association and its Owners. They are one rule applied to two different charges, each configured where it belongs. **Associations never read a Mandate's setting, and a Mandate never reads an Association's.** A Unit may sit under a `whole_period` Mandate inside a `pro_rata` Association without inconsistency.
>
> Two sentences of the Brief 9 amendment above still carried round 6's fallback and are superseded:
> 1. *"When step 8 builds the Management Mandate, the setting moves to the Mandate. The Association's copy then becomes a fallback, read only when no Mandate exists for the Unit and period."* — Superseded. The setting does not move: the Association keeps its own `periodApportionment` for levies (Brief 8 B) and the Mandate carries its own for rent (step 8, built in Brief 11 section 8). Neither is a fallback for the other.
> 2. *"The fallback 'Association's copy only when no Mandate exists' crosses assoc → pm, so it can only be resolved at the composition root, or through a value pm exports. Which of those it is, is round 7 (R7-0a)."* — Superseded. Round 7 answered by removing the crossing: nothing is resolved at a composition root and pm exports no value for it.
>
> What stands unchanged: one function applies the rule, core's `ownersForPeriod` (`src/areas/core/ownership-period.ts`), which takes the setting as a parameter; each Module resolves the setting from its own record and passes it in (assoc from the Association, pm from the open Mandate through `rentPeriodOwners` in `src/areas/pm/mandate/mandate.service.ts`); no code reads both sources. Step 8 backfilled every Mandate as `whole_period`; nothing in Phase 0 sets `pro_rata` on a Mandate.

Also in the ADR's "Amendment (Brief 9...)" first bullet, *"Until step 8 exists, `periodApportionment` lives on the Association"* should read *"`periodApportionment` lives on the Association for levies"* — the "until" implied the move that no longer happens. One line.

## 6. RUN-DECISIONS

- **S8-1 (deferred, contract amendment 1):** M6-Q2's correction path (a back-dated change of Owner as a reversing correction, refused when covered rent was paid out) is not built. Step 8 keeps today's behaviour: a back-dated Ownership closes and opens Mandates on the dates given and moves nothing in the books. Next run, with the M6 fix (Phase 1).
- **S8-2 (deferred, contract amendment 1):** the question behind R6-LR-I-1 (what a move-out does to the Mandate and the Owner's money) is not decided or built. B1's disclosure stands.
- **S8-3:** the "Mandate began / ended" Unit Event in CONTEXT.md is not written. `viewFromFold` puts every non-OWNERSHIP event into the leases list, so a Mandate event with a new `sourceKind` would reach the Unit History screen; writing one needs a screen decision first. Deferred to the step that gives Unit History a screen of its own.
- **S8-4:** the field is `feesAreAssumed` in Prisma (the codebase's camelCase, as `ownerShare` for "Owner's Share"); the plan's `fees_are_assumed` names the same column. No `@map`.
- **S8-5:** the Representative Owner is stored as `representativeOwnerUserId` (the login, as `Ownership.ownerId`) and `representativePersonId` (the core Person), both null when the Company represents the Unit. No relation to User or Person (ADR-020: no new mirror on a platform or core model).
- **S8-6:** a Unit created after the backfill with no Owner gets its Company Mandate the first time pm touches it (`ensureOpenMandate`, from the fee-settings endpoint or any Ownership write), not at Unit creation: Unit creation is core (`BuildingUnitController`) and core may not call pm. Until then `feeSettingsForUnit` returns null, which is what a Unit with no fee row returned before. ADR-023's "Units created during Phase 0 get one automatically" is met at first use, not at creation; a Unit-created observer would close that gap in the same pattern if wanted.
- **S8-7:** an active Ownership whose `endDate` has passed (possible through `PUT /unit-assignment` with an end date) keeps an open Mandate, because rent and fees today follow the active flag, not the date. The plan notes it (`notes`) instead of opening the Company's Mandate beside it.
- **S8-8:** `UnitType.serviceChargeRate` stays where it is. Step 8 needs nothing from it; the register note "serviceChargeRate goes to pm" is step 9's.
- **S8-9:** the fee-row re-point on a change of Owner writes `updatedAt: row.updatedAt` explicitly, so Prisma's `@updatedAt` does not bump it; the frozen response keeps the original stamp. Raw writes were not needed, so the Prisma transaction client is used throughout.
- **S8-10:** the step 8 down script removes every Mandate (RECORDED ones too, as the step 6 down does) and the index, and unsets `mandateId` raw; the closed Mandates' frozen terms go with them (the pre-step-8 schema has nowhere to hold them). A Unit that re-entered fee terms after a soft delete keeps two rows and is listed because the pre-step-8 unique cannot hold it.
- **S8-12:** a closed Mandate's fee terms are `closedFeeTerms` (Json: `{ serviceFeeType, serviceFeeValue, additionalFees }` or null) on the Mandate, not a copied `UnitFeeSettings` row. The backfill fills it with today's terms on every closed Owner Mandate it writes (`fees_are_assumed: true`); a Mandate closed live gets the terms it held; a closed Mandate recorded live for a past period (an inactive Ownership entered after the fact) gets null, because nobody knows. Reason in §2.5.
- **S8-11:** b9's schema banner lines 3938–3953 (the `// ===== brief 8 section B =====` banner and its Association comment) were brought in with the enum, byte for byte, so that the later merge of `4c4008d` sees identical text; the comment still describes the Association block that is not on this tree. The review's "adjusted only in a separate commit" is left for the integration pass, where the block it describes arrives.

## 7. What in the brief is wrong, or rests on something I would question

1. **"The backfill creates one closed Mandate per past ownership period, with `fees_are_assumed: true`"** is correct as code, but the seed has no past ownership period, so the headline counts the brief asks for are 0 and 42. The closed path is proved by tests, not by the seed. If the orchestrator wants it in the golden-master log, the seed needs an ended Ownership, which changes `t2-seed` and the baseline.
2. **"`whole_period` reproduces today's attribution, M6 and M10 included."** True only because today's *payment* attribution does not apportion a period at all (it takes the active Ownership at payment time, which is M6), so the setting cannot change it in Phase 0. The setting governs the one place a period is apportioned today, the Management Charge. The sentence reads as if the Mandate's setting is already on the rent path; it is not, by design, until Phase 1's M6 fix.
3. **CONTRACT-REVIEW error 10 says seven files read both `UnitFeeSettings` and `serviceChargeOverride`.** On `9043585` the fee reads in the three controllers are nested selects on `Unit.feeSettings`; only `OwnerProfileController` reads the rate in the same query. Section 7's `RentalProfile` commit (`cc8341d`) and this one touch different lines of it; see the overlap check.
4. **The contract's shared-files table lists `UnitAssignmentController` for 5 and 8 but `OwnerProfileController` for nobody.** Section 8 edits it (one nested select and one `[0]`); section 7 will too (`serviceChargeOverride`). Recorded here so the integration pass expects it.

## 8. Reopened after ledger review (`LEDGER-REVIEW-S8.md`, 2026-11-09)

Six defects, each fixed in its own new commit on `spike/b11-s8-step8` with a test that fails on `f2bc481` and passes after. Mongod 27188 checked by an exact `--dbpath` match before every run. Every commit passed the same gates as c2: golden master 31/31 identical to `base-steps` with `phase0-through-step8.ts` on a copy of `t2-seed` (slot taken each time); tsc 0 errors for `src` and `scripts`; architecture test 55/55 with no allowlist change; `src/areas` suites (93 → 96 as the tests grew); books/owner-invoice/owner-ledger 226/226; the four mongo suites live on 27188, none skipped (mandate 10 → 13 tests, counter-floor 4, partial-unique 22, gateway-overpayment 3). Each fix's test was run against the previous commit's production files (`git checkout <prev> -- <file>`, run, restore) and failed there.

| # | Severity | Defect | Fix | Test (fails on f2bc481) | Commit |
|---|---|---|---|---|---|
| D1 | money, high | four routes called `changeOwnership(prisma, …)` outside a transaction; a sync that failed partway stranded the live fee row on a closed Mandate and later payments took fee 0 (P4) | the four callers (`OwnershipController` update and delete, `UnitAssignmentController` clear and end-date) run `changeOwnership` inside `prisma.$transaction`; the sync's step 3 moves **every** live row that is not on the open Mandate, not only rows from a Mandate closing in the same call; `feeSettingsForUnit` throws `FeeTermsStrandedError` instead of answering null when a live row sits anywhere but on the open Mandate (no fee is computed from a state the rules never produce) | `src/areas/core/ownership-change-transaction.test.ts` (static: no production file hands `changeOwnership`/`openOwnership` the plain client; 4 hits on f2bc481); mongo "D1: refuses the fee while a live row is stranded…" (f2bc481 returns null and leaves the row); mongo "D1: … all-or-nothing" (passes on f2bc481 too: it documents the mechanism the routes now use, the transaction; the static test is what fails there) | `aa837b8` |
| D2 | medium | a refused observer left the Ownership change saved and the API answered 500 (P5, P6) | with D1 the write is atomic; the index refusal (P2002) is named `OneActiveMandateError` (a `ConflictError`, 409, code `ONE_ACTIVE_MANDATE`) by the service, and the five Ownership routes answer an `AppError` with its status | mongo "D2: making an old Ownership active again beside the active one is refused as a 409 and nothing is saved" (f2bc481: a raw Prisma error, no status) | `d19a329` |
| D3 | medium | entering the first Owner on a Unit with no Lease recomputed the Unit's first date forward, soft-deleted the Company's Mandate and rewrote its span to zero days (P7b) | the Unit's first date never moves later than the earliest Mandate that already exists; the Company Mandate closes on the Owner's start and keeps its span | pure "D3: entering the first Owner on a Unit with no Lease closes the Company's Mandate on the Owner's start; its span stays recorded" (f2bc481 withdraws it) | `e75ea1d` |
| D4 | low | an Ownership made inactive with a future end date left the Unit with no open Mandate (P8) | when no Ownership is active and no uncovered span reaches today, the Company's Mandate opens from today; the open Company Mandate is matched by identity, so the next day's sync keeps it | pure "D4: … leaves the Company's Mandate open from today, and a later sync keeps it" (f2bc481 plans no open Mandate) | `5bae99d` |
| D5 | low | `periodApportionment` was not carried to the next Mandate on a change of Owner (P9); the Management Charge guard read the open Mandate rather than the one that held the period's first day | the next Mandate inherits the setting of the Mandate open before the call; `unitsWithProRataMandate(db, companyId, day, unitIds?)` asks the Mandate covering `day`, and the draft passes the period's first day; the up script's "all WHOLE_PERIOD" check is scoped to the Mandates the backfill wrote, since a RECORDED one may already carry PRO_RATA | mongo "D5: a change of Owner carries periodApportionment to the next Mandate" (f2bc481: WHOLE_PERIOD on the new one) | `211f592` |
| D6 | low | a Unit the index refused at backfill was left half-written (BF.b2) | the up script runs each Unit's sync in its own transaction; a refused Unit is left exactly as it was and reported, and the hook still throws on any problem | mongo "D6: a Unit the index refuses at backfill … is left exactly as it was, and reported" (f2bc481: one Mandate written, row unattached) | `8cd581e` |

**Overlap check re-run on the final commit `8cd581e`** (`git merge-tree --write-tree`, no merge): **clean against both** section 5 `spike/b11-s5-kernel` `d924d3b` (9 commits; both sides touch `prisma/schema.prisma`, `area-register.ts`, `OwnershipController.ts`) and section 7 `spike/b11-s7-step9` `a990ba7` (8 commits; both sides touch `prisma/schema.prisma`, `area-register.ts`, `OwnerProfileController.ts`, `UnitAssignmentController.ts`, `demo-company.ts`, `owner-invoice.service.ts`). The two insertion conflicts reported in §4 against section 7's earlier tip `834ce40` no longer arise at its current tip.

**Decisions recorded (RUN-DECISIONS, continued).**
- **S8-13 (D2, behaviour change against ADR-018):** before step 8, `PUT /ownerships/:id { isActive: true }` on an old Ownership while another was active answered 200 and left two active Ownerships, a data fault step 6's check reports. One open Mandate per Unit makes it a 409 (`ONE_ACTIVE_MANDATE`) with nothing written. The golden-master scenario has no such step, so the outputs do not move; it needs a known-bugs pin or a one-line decision from the orchestrator, and this report records it as the recommended reading (the refusal is the only outcome consistent with one open Mandate).
- **S8-14 (D1):** `feeSettingsForUnit` now refuses rather than returning null on a stranded live row. On that state a Payment is refused (500) until the Unit's next Mandate sync, which the fix also makes self-healing; the alternative, posting fee 0 silently, is what the reviewer found.
- **S8-15 (D4):** the Company's "from today" Mandate overlaps the dates of an inactive Ownership whose end is still to come. The dates say the Owner holds the Unit, the active flag says nobody does; the Mandate follows the flag, as rent and fees do today (S8-7), and the plan notes it.
- **S8-16 (D5):** the Management Charge guard asks the Mandate covering the period's first day, open or closed. A `PRO_RATA` Mandate that began mid-month is therefore not consulted for that month's charge; nothing sets `PRO_RATA` in Phase 0, and the Phase 1/2 apportionment work decides the mid-month case properly.
- **S8-17 (D6):** `mandateStepUp`'s `Db` type now needs `$transaction`; the hook's client and the CLI's client are the full `PrismaClient`, so nothing else changes. `--dry-run` plans without a transaction, as before.

**Evidence files** (`C:\dev\sukaan-wt\.b11-s8-scripts\`): `gm/d1` … `gm/d6` with `.log` and `.compare.txt`; `gates/d1.*` … `gates/d6.*`. The reviewer's probes were not re-run as scripts (they refuse any port but 27190); each probe's state is rebuilt inside the mongo suite under the matching test name.

**Not changed, on purpose.** The `whole_period` payment behaviour, the Owner resolution in `postOwnerRentCollection`, the frozen fee-settings responses, and the seed. The reviewer's two notes under Q4 (a single PRO_RATA Unit refuses the whole Company's draft; the refusal reaches the API as a 500) stand: nothing sets PRO_RATA in Phase 0, and the draft's status mapping is a screen decision for the step that builds pro-rata charges.

## Summary (6 lines)

1. Step 8 is on `spike/b11-s8-step8`, pushed: c1 `b978867` (b9's enum and `ownership-period.ts` byte for byte), c2 `f2bc481` (the Mandate), then one commit per ledger defect: D1 `aa837b8`, D2 `d19a329`, D3 `e75ea1d`, D4 `5bae99d`, D5 `211f592`, D6 `8cd581e`; nothing merged.
2. Backfill on the seed: 42 Mandates (40 `BACKFILL`, 2 `BACKFILL_ASSUMED`: G03, G04), 0 closed; `fees_are_assumed` 0 true / 42 false; 39 fee rows attached (1 soft-deleted, charges nothing); all `WHOLE_PERIOD`; Unit Events 72 → 72.
3. Every commit: golden master 31/31 identical with the step-8 hook; tsc 0/0; architecture 55/55 with no allowlist change; books/owner suites 226/226; four mongo suites live on 27188 (exact dbpath match), none skipped.
4. Behaviour rule held and the ledger's conditions met: the fee comes from the Mandate active at payment time and is refused, never 0, on a stranded row; Ownership changes and their Mandate sync commit together (409 when a second open Mandate is asked for); a live Unit always has exactly one open Mandate; `pro_rata` exists through `ownersForPeriod` only and is carried across a change of Owner; no Unit Event is written; associations read nothing.
5. For the orchestrator: apply the ADR-046 closure in §5 (both fallback sentences); decide or pin S8-13 (the 409 that replaces a 200 which wrote two active Ownerships); RUN-DECISIONS S8-1…S8-17; overlap on `8cd581e`: clean against S5 `d924d3b` and S7 `a990ba7` (§8; the two conflicts in §4 were against S7's earlier tip).
6. Wrong in the brief: the seed cannot show a closed or assumed Mandate (no ended Ownership); "`whole_period` reproduces M6/M10" holds only because today's payment path apportions no period; `OwnerProfileController.ts` is in no shared-files row though sections 7 and 8 both edit it.
