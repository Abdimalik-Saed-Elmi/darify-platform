# Brief 9 integration report

Branch `spike/b9-integration` (sukaan-api), worktree `C:\dev\sukaan-wt\b9-int`, port 27179. Base `spike/three-lines-integration` @ `9fad621`. Written 2026-11-07 by the integration agent (Fable). Contract: `docs/briefs/BRIEF-9-contracts.md` §1 and §4.

## 1. The merges

The orchestrator merged the six sections in the contract's order (GU, SW, AC, B1, AS, SA; §4 change 18). The integration agent merged AS's re-check fix branch afterwards (step 4). Every merge commit is on the branch's first-parent line; the conflicts are the ones the merge messages record.

| # | Commit | Section and tip | Conflicts and how they were resolved |
|---|---|---|---|
| 1 | `e00d629` | GU `spike/b9-gu-guards` @ `b246a02` | None (GU's map is the base). |
| 2 | `100443b` | SW `spike/b9-sw-module-switch` @ `a6b5f86` | None. |
| 3 | `131f152` | AC `spike/b9-ac-private-acl` @ `73a37f6` | `code-area-map.ts` and `prisma-client-options.ts`: SW's and AC's blocks kept side by side; one `document` omit key. |
| 4 | `4ac852d` | B1 `spike/b9-b1-handover-money` @ `00e9024` | None. |
| 5 | `faaf96e` | AS `spike/b9-as-assoc-money` @ `ef2b01d` | `schema.prisma`, `area-register.ts` and the omit blocks: both sides' marked blocks kept. The merge left TWO `journalLine` keys in `FROZEN_RESPONSE_OMIT`; a duplicate key silently replaces the first, which would have un-hidden `bookRef`. AS's in-place key `{ bookRef, fundRef }` was kept as the one key. |
| 6 | `64ef475` | SA `spike/b9-sa-sales` @ `7452248` | `TitleController.ts` error handler: AC's `DocumentNotPrivate` branch kept, SA's coded `AppError` line replacing the old one. |
| 7 | `9a78505` | AS re-check fixes `spike/b9-as-assoc-money` @ `272f835` (step 4) | None: two auto-merges (`levy-payments.service.test.ts`, `reconciliation.b9.test.ts`, both also changed by steps 1a and 2, in other hunks). No schema change, so the "one key per model in `FROZEN_RESPONSE_OMIT`, one closing brace per model" checks had nothing to check; `git diff` of the merge shows one `journalLine` key, unchanged. |

After merges 1 to 6: tsc clean, architecture 106/106 (checked again on the tip before step 1, same numbers).

## 2. The steps

One commit per step, each with tsc clean and the architecture test 106/106.

### Step 1a: the layer-4 stubs, commit `29c4c7f`

- `src/areas/sales/record-scope.ts`: SA's STUB block (a `ForbiddenError` subclass, 403 `ACCESS_RECORD_SCOPE`, with the building named in the message) replaced by an import of SW's `RecordNotInScope` from `src/areas/platform/access/access-refusal.ts`. `assertSalesRecordInScope` throws `new RecordNotInScope("sales")`: 404, `RECORD_NOT_IN_SCOPE`, layer 4, message "Not found.", no detail about the record.
- `src/areas/assoc/record-scope.ts`: AS's STUB block (its own `Error` subclass, 404 `RECORD_OUT_OF_SCOPE`) replaced by SW's `requireInScope` / `RecordNotInScope("assoc")`. `assertInAssociationScope` keeps its signature and callers (levy-printables, reconciliation.service, levy-payments.service); `levy-payments.service.ts`'s Person check throws the same refusal through `recordNotInScope()`.
- Controllers: `LevyController.ts` and `levy-payment.controller.ts` answer `AccessRefused` with SW's `accessRefusalBody` (one shape for all four layers, `{ success, error, code, layer, module }`). `DealController.ts` and `TitleController.ts` gained the same branch: SW's refusal is not an `AppError`, so without it a layer-4 refusal on a sales route would have been a 500. `AssociationStatementController.ts` already answers any error with `statusCode` 404 and its `code`, so it needed nothing.
- Tests updated: `b9-sa-defects.test.ts` layer-4 test now asserts `instanceof RecordNotInScope`, `[404, "RECORD_NOT_IN_SCOPE", 4, "sales", "Not found."]`, and that the message names neither the deal nor the building (the stub asserted `[403, ACCESS_RECORD_SCOPE]`); `reconciliation.b9.test.ts` and `levy-printables.test.ts` assert `RECORD_NOT_IN_SCOPE` (was `RECORD_OUT_OF_SCOPE`).

### Step 1b: deal papers through AC's real private upload, commit `c51fd54`

- `src/areas/sales/deal.service.ts`: the STUB block deleted; imports `uploadFile` from `@/lib/digitalocean-spaces` and `DOCUMENT_PRIVATE`, `recordDocument` from `@/areas/core/document/document.service` (AC's versions), as the block's own comment said. `attachSignedPaper` was already written against AC's interface, so the call site is unchanged: `visibility: "private"` on the upload, `Document.visibility = PRIVATE` on the record.
- New test `src/areas/sales/deal-papers-private.test.ts` (S3 client and presigner mocked, as in AC's `digitalocean-spaces.private.test.ts`; `.invalid` endpoint, placeholder credentials): the one `PutObject` is `ACL: private`, its key is `private/units/<company>/<nanoid>.pdf` with no part of the filename ("transfer-deed-ayaan-warsame.pdf" leaks nothing), no `original-name` or `document-type` metadata, the Document carries `PRIVATE` and the filename-free locator linked to the deal, `documentReadUrl` answers a 300 s signed URL, and all eight paper kinds are private. 2/2. `deal.service.test.ts` (15) unchanged and green: with no Spaces credentials the private path's fallback URL is `fallback://private/...`, still filename-free.

### Step 2 (SW-c): the levy reminder reads the per-Company switch, commit `2ab2818`

- `src/areas/assoc/levy-arrears.service.ts:126`: `isModuleEnabled("assoc", companyId)` (synchronous, deployment switch only) became `isModuleUsable("assoc", companyId, "write")` (SW's async sibling: layer 0, released on this deployment, AND layer 1, the Company's Entitlement as Current Use). The call site already awaited.
- Tests in `levy-payments.service.test.ts` (4, were 2): not released on the deployment, active Entitlement -> `SKIPPED_MODULE_OFF`; released, no Entitlement for this Company (another Company's does not count) -> `SKIPPED_MODULE_OFF`; the Company `read_only` -> `SKIPPED_MODULE_OFF`; the Company `active` -> `SENT`, one SMS per overdue owner with a phone, same body as before.
- `isModuleEnabled` keeps no production caller (SW's unit test only). It is SW's file (`module-switch.ts`, "nobody else touches it"), so it is left as is.

### Step 3 (R7-SW-f): the tripwire inverted, commit `398b08c`

- `src/routes/admin/module-switch-proof.test.ts`: SW's "RESIDUAL, AS's R6-E-1: the Cash & Bank LIST still names the association's bank account until AS's filter lands" expected `true`. AS's bookRef filter (`association-account-pickers.test.ts`, `listAccounts`) is merged, so the list leaves the account out: the test is now "the Cash & Bank LIST leaves out the association's bank account (filtered on bookRef)", expects `false`, and passes.
- Same file, found by the first full run of the proof on the merged tip (pre-existing after merges 5 and 6, not from step 1): "lists every assoc and sales route from the real router, each behind its own Module's gate" asserted 50 routes, SW's count on its own branch. The merged router has 57: AS added `POST`/`GET /assoc/associations/:id/levy-exclusions`, `GET .../levies/:levyId/notice`, `GET .../levy-payments/:id/receipt`, `GET .../reconciliations/unresolved`, `POST .../reconciliations/:id/resolve`; SA added `POST /sales/deals/:dealId/deposit-correction`. The per-route check (each behind exactly its own Module's gate) passes for all 57; only the total moved, to 57. (The commit message lists "reconciliations list" among the seven; the seventh is the levy-payment receipt. The table above is the verified list, from `git diff origin/spike/b9-sw-module-switch HEAD -- src/routes/admin/{assoc,association,sales}`.)

### Step 4: AS's fix branch, commit `9a78505`

`git fetch origin` at 15:20 showed `origin/spike/b9-as-assoc-money` still at `ef2b01d`; the orchestrator then reported it final at `272f835` (N-1, NEW-1, NEW-2: the Fund on every association line; levies tied to runs; the levy-number counter tie). Merged with `--no-ff` at 15:43: no conflicts (see the table). After the merge: tsc clean; architecture, assoc and books suites 439 passed, 24 skipped (the mongo-backed ones, run live in §3).

## 3. The final gates on the tip `9a78505`

### 3.1 Golden master: 31/31 identical

- Hook `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts`, `--from-seed` a fresh copy of `three-base/golden-master-out/t2-seed` (copied to the session scratchpad), mongod 127.0.0.1:27179 (replica set rs0, dbpath `C:\dev\sukaan-wt\.mongo-b9-int`), slot 1 taken 15:44:23 and released after the run.
- Run exit 0 (67.4 s; 30 outputs + manifest; leak check clean; refused outbound calls 0). Compare exit 0 against `C:\dev\sukaan-wt\three-base\golden-master-out\base-steps`: **31/31 files identical** (sha256 table in `C:\dev\sukaan-wt\b9-int\golden-master-out\b9-int-9a78505.compare.txt`; run log beside it; both gitignored).
- Scripts: `C:\dev\sukaan-wt\.int-scripts\{common,mongo-up,gm-run,mongo-tests}.sh`; `common.sh` refuses any port but 27179 and any URL not on it. A first attempt ran nothing (the out directory's parent did not exist, so the log redirect failed before the harness started; the slot was released by the trap); the script now creates it, and the second attempt is the run above.

### 3.2 Mongo-backed tests on the live mongod (TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27179/?replicaSet=rs0&directConnection=true)

Reported separately, as §4 change 18 asks. `DATABASE_URL` was not set anywhere; the suites' own gate variables were.

A first live run set `TIER2_INDEX_TEST_URL` only and ran the ten files that read it: 10/10, 86/86, 0 skipped. The full vitest's skipped list (§3.3) then showed **eleven** `*.mongo.test.ts` files skipped without a database, and `src/areas/sales/double-sale.mongo.test.ts` and `src/areas/assoc/association.mongo.test.ts` were not among the ten: they are gated by `TITLE_TEST_URL` and `ASSOC_MONGO_TEST_URL` (which wants a `<name>_test` database in its URL), not `TIER2_INDEX_TEST_URL`. The script was extended to all three gates and every `*.mongo.test.ts` that reads any of them, and run again on the same mongod (127.0.0.1:27179): **12/12 files, 114/114 tests passed, 0 failed, 0 skipped.** No mongo test was skipped for lack of a database.

| Suite | Gate | Passed | Failed | Skipped |
|---|---|---|---|---|
| `src/areas/assoc/association.mongo.test.ts` | ASSOC_MONGO_TEST_URL | 4 | 0 | 0 |
| `src/areas/assoc/assoc-statements-fund.mongo.test.ts` | TIER2_INDEX_TEST_URL | 11 | 0 | 0 |
| `src/areas/assoc/levy-payments.mongo.test.ts` | TIER2_INDEX_TEST_URL | 2 | 0 | 0 |
| `src/areas/assoc/levy-run.mongo.test.ts` | TIER2_INDEX_TEST_URL | 7 | 0 | 0 |
| `src/areas/core/unit-handover.mongo.test.ts` | TIER2_INDEX_TEST_URL | 28 | 0 | 0 |
| `src/areas/platform/access/hidden-traces.mongo.test.ts` | TIER2_INDEX_TEST_URL | 2 | 0 | 0 |
| `src/areas/sales/deal.service.mongo.test.ts` | TIER2_INDEX_TEST_URL | 4 | 0 | 0 |
| `src/areas/sales/double-sale.mongo.test.ts` | TITLE_TEST_URL | 24 | 0 | 0 |
| `src/areas/sales/role-tables.mongo.test.ts` | TIER2_INDEX_TEST_URL | 3 | 0 | 0 |
| `src/lib/counter-floor-survey.mongo.test.ts` | TIER2_INDEX_TEST_URL | 4 | 0 | 0 |
| `src/lib/partial-unique-indexes.mongo.test.ts` | TIER2_INDEX_TEST_URL | 22 | 0 | 0 |
| `src/services/financial/gateway-overpayment-survey.mongo.test.ts` | TIER2_INDEX_TEST_URL | 3 | 0 | 0 |

(Per-suite counts from the verbose reporter's log; totals from vitest's summary. `double-sale.mongo` shows as "1 test" when skipped and 24 when run: its cases are nested under one gated block. `partial-unique-indexes.mongo` runs 5 of its 22 without a database and the rest only with one; all 22 ran here.) The mongod was stopped afterwards; no golden-master slot is held.

A note for the next integration pass: the brief's "TIER2_INDEX_TEST_URL gates them" covers ten of the twelve mongo suites. The other two gates predate Brief 9 (double-sale is Brief 8 H's, association is Brief 8 B's).

### 3.3 Full vitest

`npx vitest run` on the tip, no database variables set: **exit 0; 135 files passed, 11 skipped (146); 1478 tests passed, 86 skipped (1564); 0 failed.** The 11 skipped files are exactly the mongo-backed suites that §3.2 ran live (the 86 skipped tests are their file-level skips plus partial-unique-indexes' 17). No timeout flake this time. Log: `scratchpad/vitest-full.log`.

The harness killed the background shell that had run it (and a second shell waiting on it) for low system memory; the kill came after vitest had written its summary and exit code (both are in the log), during the tsc and architecture steps that followed in the same shell. Those two were re-run in the foreground (§3.4). Per the harness note, the full vitest was not started again on my own initiative; its completed result stands.

### 3.4 tsc and the architecture test

On the tip `9a78505`, foreground, after the full vitest: `npx tsc --noEmit` exit 0 (clean); `npx vitest run src/architecture` 6 files, **106/106 passed** (GU's 102 + SW's 4, the same count as before step 1). Every one of the five integration commits was checked the same way before it was made (tsc clean, 106/106; the numbers are in each commit message).

### 3.5 Push

`git push -u origin spike/b9-integration`: `64ef475..9a78505`, tracking set. Working tree clean. Nothing force-pushed, stashed, deleted or removed.

## 4. RUN-DECISIONS

- **SW-c mode.** `isModuleUsable("assoc", companyId, "write")`, not `"read"`. Sending a levy reminder writes SmsMessage rows and acts for the Module towards owners; SW's gate already refuses the reminder route (`POST .../arrears/send-reminders`) for a `read_only` Company, so the service agrees with its route (ADR-008). The smaller option, `"read"`, would let a job send reminders for a Company the platform has set read-only.
- **Sales layer-4 message.** SA's stub named the building in its message; SW's refusal says "Not found." and nothing else (Plan p.27: the record simply does not appear). The detail is not kept anywhere in the response.
- **Route count.** The proof's total was updated, not the per-route check, which is the proof.
- **Step-3 commit message.** Names "reconciliations list" among the seven added routes; the verified seventh is the receipt. Not amended (no history rewriting); corrected here.

## 5. Round 7 candidates

None new. (SW-c's mode above is a run decision under ADR-008, not a money, data or ADR-contradicting change.)

## 6. What could not be done

- Nothing in the brief was left undone. Two things to know:
  - The full vitest's background shell was reaped by the harness for low memory after vitest finished (§3.3); the result is complete, but if the orchestrator wants a second full run as a matter of record, it should ask for it: I did not restart it unasked.
  - The step-3 commit message names one of the seven added routes wrongly ("reconciliations list"; it is the levy-payment receipt). History was not rewritten; §2 step 3 has the verified list.
- The mongo gate as written in the brief (`TIER2_INDEX_TEST_URL`) misses two suites with older gates (§3.2). All twelve were run; the script in `.int-scripts` now sets all three.

---

**In eight lines**

1. `spike/b9-integration` @ `9a78505`, pushed: GU, SW, AC, B1, AS, SA merged by the orchestrator (conflicts in §1), AS's re-check fixes `272f835` merged by me with no conflicts.
2. Step 1a (`29c4c7f`): SA's and AS's layer-4 stubs replaced by SW's `RecordNotInScope` (404 `RECORD_NOT_IN_SCOPE`); the sales 403 test and assoc tests updated; four controllers answer it in SW's one shape.
3. Step 1b (`c51fd54`): deal papers through AC's real private upload; a mocked-S3 test proves ACL private, a filename-free key, a PRIVATE Document and a signed read URL, for all eight paper kinds.
4. Step 2 (`2ab2818`): the levy reminder asks SW's async per-Company `isModuleUsable("assoc", companyId, "write")`; four tests (not released, no Entitlement, read_only, active).
5. Step 3 (`398b08c`): SW's R6-E-1 tripwire inverted and passing; the proof's route count 50 -> 57 (the seven routes AS and SA added, each still behind its own gate).
6. Golden master on the tip: 31/31 identical to `three-base/golden-master-out/base-steps` (steps hook, t2-seed copy, mongod 27179, slot 1 taken and released).
7. Mongo-backed tests live on 27179: 12/12 suites, 114/114 passed, 0 skipped (two suites use `TITLE_TEST_URL` / `ASSOC_MONGO_TEST_URL`, not the brief's one variable); full vitest 1478 passed, 0 failed, 86 skipped (= the mongo suites without a database); tsc clean; architecture 106/106.
8. Run decisions in §4 (reminder mode "write"; no detail in the sales layer-4 message); no new round 7 candidate; nothing undone.

## 7. Re-integration after N-1

`spike/b9-integration` from `9a78505` to **`4c4008d`**, pushed (`9a78505..4c4008d`). SA's `1b89aa4` (N-1 per the owner's round 7 ruling: coarse coordinates are no location evidence; the 15 m radius is never widened; the 50 m cap is gone; see SA-report, "N-1 per the owner's ruling") merged with `git fetch origin` then `git -c user.name=abdimalik -c user.email=abdimaliksaedelmi@gmail.com merge --no-ff origin/spike/b9-sa-sales` in `C:\dev\sukaan-wt\b9-int`. **No conflicts**: nine files, all SA's own (`title-match-rules.ts`, `title-completeness.ts`, `title-chain.service.ts`, `double-sale.ts`, `double-sale-suite.ts`, and four test files), auto-merged by ort; no schema change, no `FROZEN_RESPONSE_OMIT` key touched. Commit "Integration 5: merge SA's N-1 per the owner's ruling (round 7) ...", as abdimalik, no co-author line. Scripts and logs in `C:\dev\sukaan-wt\.int-scripts\` (`gm-n1.txt`, `mongo-n1.txt`, `tsc-n1.txt`, `arch-n1.txt`, `full-vitest-n1.txt`; the golden-master run and table in `b9-int\golden-master-out\int-n1*`).

### 7.1 Golden master: 31/31 identical

`.int-scripts/gm-run.sh` on `4c4008d`: slot 1 taken 20:17:55 and released by the trap; mongod 127.0.0.1:27179; hook `scripts/phase0-through-step7.ts`; a fresh copy of `three-base/golden-master-out/t2-seed` (`.int-scripts/seed-copy-n1`); compared with `three-base/golden-master-out/base-steps`: run exit 0, compare exit 0, 31 files in base and 31 in the candidate, **31/31 files identical**.

### 7.2 Mongo-backed tests on the live mongod 27179: 12/12 suites, 114/114, 0 skipped

`.int-scripts/mongo-tests.sh` with `TIER2_INDEX_TEST_URL` and `TITLE_TEST_URL` = `mongodb://127.0.0.1:27179/?replicaSet=rs0&directConnection=true` and `ASSOC_MONGO_TEST_URL` = `mongodb://127.0.0.1:27179/b9_int_assoc_test?...`; exit 0.

| Suite | Gate | Passed | Failed | Skipped |
|---|---|---|---|---|
| `src/areas/assoc/association.mongo.test.ts` | ASSOC_MONGO_TEST_URL | 4 | 0 | 0 |
| `src/areas/assoc/assoc-statements-fund.mongo.test.ts` | TIER2_INDEX_TEST_URL | 11 | 0 | 0 |
| `src/areas/assoc/levy-payments.mongo.test.ts` | TIER2_INDEX_TEST_URL | 2 | 0 | 0 |
| `src/areas/assoc/levy-run.mongo.test.ts` | TIER2_INDEX_TEST_URL | 7 | 0 | 0 |
| `src/areas/core/unit-handover.mongo.test.ts` | TIER2_INDEX_TEST_URL | 28 | 0 | 0 |
| `src/areas/platform/access/hidden-traces.mongo.test.ts` | TIER2_INDEX_TEST_URL | 2 | 0 | 0 |
| `src/areas/sales/deal.service.mongo.test.ts` | TIER2_INDEX_TEST_URL | 4 | 0 | 0 |
| `src/areas/sales/double-sale.mongo.test.ts` | TITLE_TEST_URL | 24 | 0 | 0 |
| `src/areas/sales/role-tables.mongo.test.ts` | TIER2_INDEX_TEST_URL | 3 | 0 | 0 |
| `src/lib/counter-floor-survey.mongo.test.ts` | TIER2_INDEX_TEST_URL | 4 | 0 | 0 |
| `src/lib/partial-unique-indexes.mongo.test.ts` | TIER2_INDEX_TEST_URL | 22 | 0 | 0 |
| `src/services/financial/gateway-overpayment-survey.mongo.test.ts` | TIER2_INDEX_TEST_URL | 3 | 0 | 0 |

`double-sale.mongo` includes the rewritten location test ("never widens the radius (round 7 N-1) ..."), green on the real mongod. The three suites that fail on the SA branch alone (`assoc-statements-fund`, `levy-payments`, `unit-handover`: three-base-era copies missing `listingId` / `basisPoints`) pass here, where B1's and AS's versions live.

### 7.3 Full vitest

`npx vitest run` on `4c4008d`, no database variables: **exit 0; 135 files passed, 11 skipped (146); 1484 tests passed, 86 skipped (1570); 0 failed.** The 11 skipped files are the mongo-backed suites run live in 7.2. `9a78505` gave 1478 (the net +6 are SA's N-1 tests).

### 7.4 tsc and the architecture test

`npx tsc --noEmit` exit 0 (clean). `npx vitest run src/architecture`: 6 files, **106/106 passed** (GU's 102 + SW's 4, unchanged).

### 7.5 Push, and what was left

`git push -u origin spike/b9-integration`: `9a78505..4c4008d`, tracking set, working tree clean. mongod 27179 stopped (`mongo-up.sh down`); mongod 27172 (SA's) stopped; no golden-master slot held; nothing force-pushed, stashed, deleted or removed. No new run decision and no new round 7 candidate from the merge itself; SA's are in SA-report (SA-RD-22 to SA-RD-25, R7-SA-11).
