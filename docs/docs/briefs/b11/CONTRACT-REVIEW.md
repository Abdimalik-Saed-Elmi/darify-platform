# Brief 11: architecture review of the contract

**Reviewer:** the architecture reviewer (Opus), working read-only. I did not write the contract or any section.
**Reviewed:** `docs/briefs/BRIEF-11-contracts.md` (21:45), checked against `BRIEF-11.md`, round 7, ADR-041, ADR-046, ADR-048, **ADR-049** (written by section 1 while this review ran; where it decides something, it wins), `KERNEL-SPLIT-design.md`, `PHASE-2-prerequisites.md`, `BOOKS-INVERSION-count.md`, `PHASE-0-plan.md` steps 8–9, `known-bugs-phase0.md`, and `ALL-QUESTIONS-CLOSED.md` (in progress).
**Method:** `git -C C:\dev\sukaan-wt\three-base` with `rev-parse`, `log`, `show`, `ls-tree`, `grep`, `diff` and `merge-tree --write-tree` only. Nothing was checked out, committed or pushed. `merge-tree` wrote loose tree objects and nothing else.

**Result: 18 contract errors (8 WRONG, 10 MISSING).** The facts in §0 hold. The line plan's outcome, a tree equal to `9043585`, can be reached. But O-1 does not merge cleanly as written. The golden-master rule cannot be met by sections 4, 7 and 8 as worded. And the `RentalUnit` "reconcile when the modules land" claim is false.

---

## 1. Facts (§0)

| Claim | Verdict | Evidence |
|---|---|---|
| `main` = `bb33179`; `phase-0/boundaries` does not exist | **CONFIRMED** | `rev-parse origin/main` = `bb33179`. No `boundaries` ref locally or on `ls-remote origin` apart from `spike/p0-boundaries-rehearsal`. |
| Rehearsal `628cf7d` = `main` + 25 commits, directly on `main` | **CONFIRMED** | `rev-list --count origin/main..628cf7d` = 25; `--merges` = 0; `merge-base` = `bb33179`. The first is `1c3626c` (harness) and the last is `628cf7d` (step 7 down). |
| `9043585` = rehearsal + Tier 2 tip `a083872` + two register lines; no assoc and no sales code | **CONFIRMED** | Parents: `628cf7d a083872`. The message names the two lines (`PostingFailure`, `DocumentNumberCounter`, both books). The Tier 2 chain forks at `676528b`, which is rehearsal commit 13 of 25. `ls-tree` shows no assoc or sales files. `areas.ts` lists only the empty areas (ADR-041(c)), and the schema has no `assoc_`/`sales_` collection. |
| `a083872` ledger-accepted, "releasable" | **CONFIRMED** | `BRIEF-6-progress.md` 03:14: "`352e869` + RC5 + RC6 + `a083872` is RELEASABLE … ship the stack whole". *Note:* ADR-049's open point cites the older `352e869` as the Tier 2 tip. That is stale: the releasable stack runs to `a083872`, and "never RC5-1 without RC6" applies. |
| `4c4008d` gates: GM 31/31; mongo 114/114 across 12 suites, 0 skipped; vitest 1,484/0; architecture 106/106 | **CONFIRMED** | `b9/INTEGRATION-report.md:161,165`; `BRIEF-9-progress.md` 20:28. |
| O-5's premise that `main` "may already carry" the Tier 1 fixes | **MISSING (error 4)** | This can be settled now. `fix/s1-automation-company-scope` `60cc85c`, `fix/s4-optional-auth-blacklist` `7e83d23` and `fix/s6-cancelled-membership` `3e8a746` all fork from `bb33179`. None is an ancestor of `main`, `9043585` or `4c4008d`, and each still differs from `main` (5, 2 and 2 files). Each `merge-tree` onto `9043585` is clean (0 conflicts). The web fix S2 (`fix/s2-proxy-image-served`, in `sukaan-web`) is not mentioned anywhere. ADR-049 U7 keeps all four as code that is still needed. |

## 2. The line plan

### O-1: cherry-pick 25, then merge three-lines-base. **WRONG as written (error 1)**
- After the cherry-picks, the new commits have new SHAs. So the merge base of the cut branch and `9043585` is **`bb33179`**, not `628cf7d`. I simulated the merge exactly: `git merge-tree --write-tree --merge-base=bb33179 628cf7d 9043585`. The cherry-picked tip's tree equals `628cf7d`'s, because the rehearsal sits directly on `main`.
- **Result: exit 1, four add/add conflicts:** `scripts/golden-master/scenario.ts`, `src/architecture/area-register.ts` (the two register lines), `src/services/financial/account-ledger.service.known-bugs.test.ts` and `deposit-settlement.service.known-bugs.test.ts`.
- Diffing `9043585` against the result tree shows **only the conflict markers and the "ours" side** (100 inserted lines in those 4 files). Every auto-merged file equals `9043585`. So taking `9043585`'s side in all four gives a tree **identical** to `9043585`.
- **So the identical tree can be reached, but not by a clean merge.** Brief §4 says to stop and report if anything behaves differently. A section 4 agent that meets four conflicts may stop, or may resolve them by hand. The contract tells it neither.
- **A simpler equivalent:** fast-forward `phase-0/boundaries` to `628cf7d`, then to `9043585`. The commits are byte-for-byte the rehearsal's ("unchanged" in the strongest sense). There are no conflicts and no duplicate commits, and every later section merge has base `9043585`.

### O-1 against ADR-049. **WRONG (error 2)**
- ADR-049 ("One open point") records the default as: Tier 2 lands **"as its own commits after steps 3–7, each with its reviewed delta re-verified on the branch"**.
- O-1 merges `9043585` instead. That brings the Tier 2 commits in with the deltas verified on the `676528b` lineage, not on the branch.
- The two defaults differ, and the difference matters for O-3 (below). If section 4 follows ADR-049 and re-creates Tier 2 by cherry-pick, `9043585` is never an ancestor of `phase-0/boundaries`.
- One of the two documents must change before section 4 starts.

### O-3: sections 5–8 from `9043585`, merged later. **CONFIRMED only on a condition; the "each merges cleanly" claim is WRONG (error 3)**
- **It works if `9043585` itself is an ancestor of `phase-0/boundaries`**, through a fast-forward or a no-ff merge of `9043585`, with the tree verified by a quiet diff against `9043585`. Then every section's merge base is `9043585`, and the first section merge is in effect a fast-forward.
- **If `phase-0/boundaries` reaches the same tree any other way**, the merge base falls back to `bb33179`, and every section merge replays all of steps 3–7 and Tier 2 as conflicts. The other ways are: an ADR-049-style Tier 2 cherry-pick, a squash, or section 4 stopping at the conflicts.
- **"Each merges cleanly" holds only for the first section merged.** Sections 5, 7 and 8 edit the same files (item 3). The later merges will conflict, and the stale-entry rule (ADR-041(l)) can fail on a merged tip even when both branches passed alone.
- **ADR-049's gate sentence for section 5 contradicts O-3.** It says the split "may be built the moment section 4 has cut the branch". O-3 says no section waits for section 4.

### O-2: modules stay on b9-integration. **CONFIRMED**
- It matches ADR-041(h) ("no `assoc` code merges until it is done"), R6-0d ("no `assoc` code reaches `phase-0/boundaries` or `main` until P2-1 closes") and ADR-048's condition-1 amendment.
- Keeping sales with assoc is right, because sales cannot be cut out cleanly. It shares core files with assoc (`unit-roles.ts`, `unit-role.service.ts`, `unit-handover.ts`, `ownership-handover.ts`) and books files (`sales-deposit-accounts.ts`, `document-numbering.ts`) on `4c4008d`.

### Brief 11 against O-1 to O-5
- **Brief §5: "the two new modules exist but have not yet merged into the line, so the machinery moves once for every area".** O-2 and O-3 run the split without the modules, so this does not hold. **MISSING (error 5).**
  - `merge-tree 23c0f2f 4c4008d` (kernel proof with GU, against b9) gives **4 conflicts**, all in the architecture machinery: `code-area-map.ts`, `architecture.test.ts`, `architecture-negative.test.ts`, and `known-unmapped.ts` (add/add).
  - The b9 utils still need placing (design §9: `apportion.ts`, `calendar-period.ts` and `due-date.ts` go to kernel; `payment-application.ts` and `statement-lines.ts` go to books).
  - So the machinery moves twice, once now and once when the modules land. The contract should say so and plan for it.
- **Brief §5: "the port and its pinning machinery (`ruled-edges.ts`, the decision file) are retired by this work".** The port is on **no** base. `person-identity.port.ts` and `ruled-edge*.ts` are absent from `9043585`, `4c4008d` and `23c0f2f`; they exist only on `spike/p0-q4-14-port` (`36ed122`) and `spike/b8-a-p6`. There is nothing to retire on the line. The brief rests on a wrong fact here, and the contract does not say so (part of error 5).
- **Brief §4: "stop and report if any step behaves differently".** Under O-1 as written, the conflicts above will trigger this rule (error 1).

## 3. Section overlaps

### Sections 5 and 7. **WRONG (error 7). Section 5 is not "map in place, nothing moves"**
The design (`KERNEL-SPLIT-design.md` §3, §6.1, §10) includes much more than map lines:
- **The `454dada` replay** (`b082dbd` on the proof). It drops `company Company @relation` on Building, UnitType, **Unit**, Ownership, Facility and Document, and rewrites 8 sites. It changes `BuildingController.ts`, `BuildingUnitController.ts`, `UnitCompanyController.ts` and `UnitTypeCompanyController.ts`. These are **4 of the 17 files that hold step 9's rent fields** (the files changed between `9043585` and `23c0f2f`, intersected with the rent-field readers).
- **K-S1** (2–4 days) repoints **30 `owner:` sites in 10 files**. I counted exactly 10 on `9043585`. They include `UnitAssignmentController.ts` and `owner-invoice.service.ts` (also section 7), and `OwnerFinanceController.ts` and `owner-ledger.service.ts` (also section 8).
- **K-S3** is a data migration (`Person.userId` → `User.personId`, R6-J-1). It needs a golden-master hook (error 11).
- **K-C6** in `UnitCompanyController.ts`, and the audit-writer move.
- `schema.prisma`'s `Unit` model is edited by both sections (the relation drop next to `companyId`, and step 9's field changes), as is `area-register.ts`.

**And the contract names neither a scope nor a base for section 5 (error 6, MISSING):**
- **Base.** The proof `345758a` (about 1.5 of the design's days) descends from `9043585`, so O-3 holds if section 5 stacks on it. The contract says "from 9043585" and leaves it to chance whether the proof is reused.
- **What to take from GU.** `23c0f2f` (GU) adds J-1 and J-3, which are review fixes. It also adds J-2's `known-hops.ts` 21-entry snapshot and the unmapped-file list, which **R7-GU-1 (a) holds**. Section 5 should take J-1 and J-3 and leave J-2's snapshot held.
- **Which items.** Of the design's items, which are built this run? K-S1 may be counted under the step 5 remainder (design §10).
- **`Person.userId` must not be dropped this run.** `4c4008d:src/areas/sales/double-sale.ts:794` reads `person.findFirst({ where: { userId } })` (R7-SA-3's self-clearance check). Dropping it breaks sales when the modules land.

### Sections 6 and 8, both touching books. **CONFIRMED in part**
- On `9043585` no books file names `UnitFeeSettings`/`feeSettings`. The 15 files that do are pm, routes, seed and the architecture fixtures. So section 8 can be built without a books → pm read.
- **What the contract leaves out (part of error 12):** known-bugs row 9 places the M6 behaviour at `owner-ledger.service.ts:150-186`, `rent-postings.service.ts:196-212`, `rent-posting-plans.ts:126`, `payment-split.service.ts:153-163` and `books-catch-up.service.ts:186`.
  - Section 8's fee repoint lands in `owner-ledger.service.ts`. Books imports that file (4 allowlist entries), and section 6's slices move code next to it.
  - Both sections touch the M6 path.

### Section 7's `RentalUnit` against F's. **WRONG (error 8): they will not "reconcile when the modules land"**
- **F's table means something else.** It is an effective-dated attach/detach record, with `unitId` not unique and `@@index([unitId, effectiveTo])`. The schema comment on `4c4008d` says: *"No existing Unit has a row: nothing backfills it and no PM code reads it yet."*
- **b9 code reads an open row as "pm manages this Unit".** `src/areas/pm/unit-handover.ts:187` CONTINUEs when an open row exists. `:202` (ledger D5) treats the Unit as "in pm" for joint buyers.
- **So section 7's backfill changes sales behaviour.** Section 7 creates an open row for every live Unit to carry the rents. Once the lines meet, every Unit is "in pm", and every sale handover takes the D5 path.
- **The contract has not designed where the rents live across periods.** Detach and re-attach creates a new row: are the rents copied forward?
- **The schema and register will collide.** F's model and register comments ("Period only… no existing Unit has a row yet") become false, so the text differs and gives add/add conflicts at best.
  - If section 7 places `model RentalUnit` at a different anchor, git merges **both** definitions without a conflict. Prisma then refuses the duplicate model, and the register holds two entries.
  - F's block sits under the "brief 8 section F" banner after `BulkUtilityBillPayment`, next to `SalesInventoryItem`, which section 7 cannot copy.

### `PeriodApportionment` and `ownersForPeriod`. **MISSING (error 9)**
- Section 8 is told to use "ADR-046's enum". **That enum and the one function that applies it exist only on `4c4008d`:** `enum PeriodApportionment { WHOLE_PERIOD PRO_RATA }` at schema line 3948, inside the assoc block, and `src/areas/core/ownership-period.ts` (RUN-DECISIONS B-1). Neither is on `9043585`.
- If section 8 re-creates them, it gets the same duplicate-definition failure as `RentalUnit`. It also breaks ADR-046's amendment: "the rule has one implementation".

### Who owns `UnitFeeSettings`. **MISSING (error 10)**
- Plan step 8 moves `UnitFeeSettings` under the Mandate. Step 9 moves the Management Charge rate (`Unit.serviceChargeOverride`, plus whatever is decided for `UnitType.serviceChargeRate`).
- **7 files read both:** `OwnerProfileController.ts`, `UnitAssignmentController.ts`, `OwnerFinanceValidation.ts`, `service-charge-rate.service.ts`, `src/prisma/demo-company.ts`, `area-register.ts` and `scenario.ts`.
- `UnitFeeSettings.unitId` is `@unique`. That cannot hold fees for each Mandate across closed and open periods (ADR-025, `fees_are_assumed`), so section 8 has to change it.
- The contract names neither the owner of each field nor the owner of each shared file.

## 4. The golden master

### Steps 8 and 9 can stay identical, but not under the contract's rule. **WRONG (error 11), plus MISSING (error 12)**
- **The hook (error 11).** The contract fixes `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts` for every section.
  - On the restored `t2-seed` (taken at `676528b`), step 8 and 9 readers repointed to Mandates or `RentalUnit` rows find nothing unless their backfill runs first. Section 5 has the same problem if K-S3 is built.
  - The repo's pattern is a cumulative hook per step (`phase0-through-step5/6/7.ts`). Sections 7 and 8 build theirs in parallel, so the integration pass needs one hook that runs step 8 then step 9 (and K-S3).
- **The M6 pin (error 12).** Known-bugs row 9 is "**Not masked**… It also guards Phase 0 step 8: a Mandate lookup that picks the closed backfilled Mandate moves these rows."
  - Brief §8 says "governing rent apportionment". ADR-046 says Phase 0 reproduces M6 and M10, and `whole_period` is today's behaviour only for the Management Charge.
  - If the setting really governs rent attribution, it fixes M6-Q1 and changes `owner-*-ledger.json`, `payments.json` and `journal-lines.json`.
  - The contract has to say: the fee is read from the Mandate active **at payment time**, `whole_period` reproduces today's attribution, and only `pro_rata` takes the new path.
- **Also unstated:**
  - The scenario writes `serviceChargeOverride` through `setOwnerUnitServiceCharge` (`scenario.ts:174,176`), so section 7 must keep that response byte-identical.
  - Any "Mandate began" Unit Event (CONTEXT.md lists it) must not reach the existing Unit History screen's output.
- The dump compares screen outputs plus collection-count NOTEs (`run.ts:249`), so new collections are not by themselves a difference.

### Section 4's baseline. **WRONG (error 13)**
- `base-steps` is `9043585`'s output: Tier 2 behaviour plus Tier 2's harness probes (for example `invoice-delete-m9-probe.json`). Its log says: seed taken at `676528b`, candidate `9043585`.
- Section 4's 25 cherry-picks have **no Tier 2**, so "every commit 31/31 identical to base-steps" cannot hold. `base-nohook` against `a083872`'s own output is 26/31, differing in the WaafiPay reference ids, which shows these baselines are not interchangeable.
- The harness does not exist before `1c3626c`, and the architecture test does not exist before `13c87b6` (commit 15 of 25). So "golden master and architecture test at each step" cannot be met literally.
- **What works:** a quiet diff of each cherry-pick against its rehearsal commit at every step. The trees must be equal because the parent is the same. Then the step 3–7 runs against the rehearsal's own `reh-base`, and `base-steps` only after `9043585` is on the branch.

### The kernel split staying identical. **CONFIRMED for what the proof covered**
- `345758a` and `23c0f2f` are both 31/31 against `base-steps`, from their commit messages and design §7.
- The proof did **not** build K-S1, K-S2 or K-S3. They stand as residue entries. So identical output for those is unproven, and K-S3 needs the hook (error 11).

## 5. Section 6's size and first slice. **MISSING (error 14)**
- **P2-1 cannot close this run.** It is 12–21 engineer-days (P2-1 estimate). Stacked slices work only if every slice shrinks the allowlist on its own. The contract gives no rule that guarantees that.
- **Sequencing is forced (ledger D6: "the ports come before the adapters are moved"), and the code confirms it.**
  - `books-catch-up.service.ts` imports `stock-postings`, `event-postings`, `rent-postings` and `supplier-utility*`.
  - `books-subledgers.service.ts` imports `opening-balances-rules` and `supplier-utility-*`.
  - `opening-balances.service.ts` imports `opening-catch-up`.
  - Moving any adapter into its module first **adds** a books → module import entry, which the shrink-only rule forbids.
- **Count drift.** The count was made at `dfd3459`. The 107 books entries still hold on `9043585` (re-grepped: 107), but the 143 sites have not been recounted since Tier 2 changed `rent-postings`.
- **b9 overlap.** b9 changed **8 of the 17 P2-1 files**: `accounting.service` (+27), `books-catch-up` (+12), `books-subledgers` (+20), `books.service` (+94), `opening-balances` (+3), `rent-postings` (+87), `rent-posting-plans` (+43) and `supplier-utility-repost` (+7). It also changed `charges.ts` (+59), `owner-ledger.service`, `owner-charge.service` and `payment-split.service`. Each slice will have to be merged again with b9 at the assoc landing.
- **A sensible first slice, from the count document:**
  - **Slice 0:** recount on `9043585` with `count-books.js`, and **write down the stop rule before counting.** For example: stop at a slice boundary if a slice's actual cost is above 1.5x its group's high figure, or if the projected total is above 21 days.
  - **Slice 1:** the port design (0.75–1.25 days) plus one module end to end through it. Take **stock and shop**:
    - `stock-postings.service.ts`, 5 entries, a 3-way split, 0.75–1.0 days;
    - the stock and shop reads in `books-catch-up` and `books-subledgers` via the new ports.
    - b9 has not touched `stock-postings`, and stock and shop are clear of the assoc and M6 paths.
  - **Defer:** `rent-postings` (the M6 path, section 8's file, and +87 on b9) and `accounting.service` (it waits on the Expense home) until later slices.
- The contract's "ledger per slice" gate is right. Criterion 7 needs the 3 hr writes in `event-postings`, which makes a good slice 2.

## 6. Gaps

- **Section 7 has no ledger review. WRONG (error 15).**
  - Plan step 9 lists "schema, backend, **ledger**". "Steps 1, 8 and 9 also need ledger."
  - ADR-049's gate sentence for section 7 includes "the ledger review".
  - The contract's table and §4.3 give ledger review to sections 6 and 8 only.
  - The plan's independent-reviewer check for every step is also not in the contract for sections 7 and 8.
- **Round 7's changed defaults, and step 8's inherited obligations, are assigned to no section. MISSING (error 16).**
  - `ALL-QUESTIONS-CLOSED.md` marks these "NOT BUILT … a Brief 10 item, Brief 10 never ran":
    - R7-SA-8 (the subdivider rule, with hold-rate measurement);
    - R7-SA-4 (`acknowledgeShortfall` plus an alarm row);
    - R7-SA-7 (forfeiture needs only no open hold);
    - R7-AS-6 (budget cancellation);
    - R7-B1-1(c) (hide pre-handover Invoices from the tenant portal);
    - R7-AS-1's line on the association statement;
    - R7-SW-2's ADR-008 amendment.
  - Step 8 inherits two items the contract does not mention:
    - R7-B1-1: "the M6-Q2 correction path stays in step 8";
    - R6-LR-I-1: "decide the move-out question alongside M6-Q1 in step 8".
  - Each needs an owner and a section, or an explicit "deferred" entry in RUN-DECISIONS. The owner will meet the first four in the demo.
- **Section 9's demo cannot be built as the contract frames it. MISSING (error 17).**
  - **No seed for two of the lines.** On `4c4008d` the only seed paths are `db:seed` and `db:seed:demo` (PM's demo Company). The diff from `9043585` to `4c4008d` adds no seed or fixture for associations or sales.
  - **No screens for two of the lines.** `sukaan-web` `main` has no association or real-estate screens at all. Its only `sales` files are POS. The only association web work is PDF templates and one statement page on `spike/b8-e-assoc-statement-pdf` and `spike/b9-as-assoc-web`, on no line. Assoc and sales routes exist in the API only (`src/routes/admin/assoc`, `association` and `sales`). So the demo for those two lines has to be a scripted walk through the API, and the contract gives section 9 no web scope.
  - **Title evidence needs storage.** It goes to Spaces as a private object (U9). There are no credentials (the no-secrets rule), so a local storage stub is needed.
  - **Entitlements.** The seed must write assoc and sales Entitlements, or SW's switch makes those lines unreachable.
  - **Clearing a hold.** It needs a third user who touched nothing (R7-SA-3).
  - **The double sale has to be the right kind.** R7-SA-8 is unbuilt, so a demo with a subdivided parcel will hold legitimate sales. The refused double sale must use the same plot.
  - **It needs a local MongoDB replica set** (Prisma transactions).
- **Smaller gaps, assigned to nobody. MISSING (error 18).**
  - Who edits ADR-046 to close its gap. R7-0a, and `ALL-QUESTIONS-CLOSED.md` row 168, say "section 8 closes the gap in ADR-046". But section 8 is an api section, and only the orchestrator commits to the docs repo.
  - The status-page generator. Section 1's finding 5 says it still headlines a predecessor deploy failure, and that is code.
  - Agent-hours per model.
  - Section 2 must run after round 8 exists, if it does.

---

## Recommended contract changes

1. **O-1, mechanics.** Make `phase-0/boundaries` by **fast-forward to `628cf7d`, then to `9043585`**. Record this as a RUN-DECISION: the rehearsal's commits unchanged, byte for byte.
   - If the owner wants new commits, cherry-pick the 25, then do a no-ff merge of `9043585`.
   - Resolve the four known add/add conflicts (`scenario.ts`, `area-register.ts`, the two `known-bugs` tests) by taking `9043585`'s side.
   - Gate the result on a quiet diff against `9043585`.
   - Tell section 4 these four conflicts are expected and are not a "difference" under brief §4.
2. **Reconcile with ADR-049.** Replace ADR-049's "Tier 2 as re-cherry-picked commits" default with O-1's merge of `9043585`, and correct its stale `352e869` to the `a083872` stack. Say why: O-3 depends on `9043585` being an ancestor. Re-verify the Tier 2 delta once on the branch: `base-steps` against the pre-merge step-7 output (`reh-base` lineage) gives exactly the reviewed Tier 2 deltas.
3. **Amend section 5's gate sentence** to "may branch now on a `spike/*` name (ADR-048 amendment); merges after section 4". Change O-3's "each merges cleanly" to "the first merges as a fast-forward; later merges are resolved by the orchestrator".
4. **State the Tier 1 fact in §0** (S1, S4 and S6 are on no line; each merges cleanly onto `9043585`; S2 is in `sukaan-web`). Decide O-5: merge the three API fix branches onto `phase-0/boundaries` at integration, each with its golden-master result recorded, or record them as deferred.
5. **Section 5's base and scope.**
   - Branch from **`345758a`**, not bare `9043585`. Cherry-pick GU's J-1 and J-3 from `23c0f2f`, but **not** J-2's `known-hops.ts`, which R7-GU-1 option (a) holds.
   - List which design items are built: rules plus tenancy key; the `b082dbd` replay; audit move; K-S2; K-C6; K-S1 or not; K-S3 add-and-backfill.
   - **Forbid dropping `Person.userId`** this run (`double-sale.ts:794` on b9).
   - Record that the port and `ruled-edges.ts` were never on the line, so there is nothing to retire. The ADR-019/041 port amendments are superseded unbuilt.
6. **Overlap table, rewritten with files.**
   - Sections 5 and 7 share `BuildingController`, `BuildingUnitController`, `UnitCompanyController`, `UnitTypeCompanyController`, `UnitAssignmentController`, `owner-invoice.service`, the `Unit` model, `area-register.ts` and `code-area-map.ts`.
   - Sections 5 and 8 share `OwnerFinanceController`, `UnitAssignmentController` and `owner-ledger.service`.
   - Each section runs a weekly check-without-merge (ADR-048's method) of its tip against the others' tips and reports the conflicts.
7. **`RentalUnit`.** Choose one, and write it into the contract:
   - Option 1: step 9's fields go on a **separate 1:1 pm rental profile**, leaving the Brief 8 F period table alone. This is the smaller option and matches the plan's wording "pm rental profile".
   - Option 2: the fields go on the F table. Then section 7 copies the F model block and register entry **byte for byte at the same anchor** in its first commit, adds fields in a later commit, and specifies carry-forward on re-attach. Section 7's report must also list the b9 behaviour its backfill changes (`unit-handover.ts` lines 187 and 202).
   - Either way: no declared relation to `Unit` (a mirror would fail ADR-020).
8. **`PeriodApportionment`.** Section 8 brings in the b9 `enum PeriodApportionment` and `src/areas/core/ownership-period.ts` byte for byte (same text and anchor; the assoc comment adjusted only in a separate commit), and uses `ownersForPeriod` rather than a second implementation.
9. **Field ownership.**
   - Section 8 owns `UnitFeeSettings` (including relaxing the unique `unitId`), `origin`, `fees_are_assumed` and `periodApportionment`.
   - Section 7 owns the five `Unit` rent fields (monthly, daily, weekly, bi-annual, annual), `status` and `serviceChargeOverride`. The contract decides who owns `UnitType.serviceChargeRate`.
   - Neither section edits the other's fields. Section 7 does not drop `Unit` fields (step 13 does).
10. **Golden-master hooks.**
    - Section 5 (if K-S3), section 7 and section 8 each add a cumulative hook (`phase0-through-step8.ts`, and a step 9 hook that does not import step 8) and compare against `base-steps`.
    - The orchestrator writes one combined hook at integration: steps 3–7, then K-S3, then 8, then 9.
11. **Section 8's behaviour rule.** The fee comes from the Mandate active **at payment time** (known-bugs row 9). `whole_period` reproduces today's attribution, including M6 and M10. The `pro_rata` path exists but no seed or backfill sets it. Mandate Unit Events must not change the existing Unit History screen output.
12. **Section 4's baseline.**
    - For each cherry-pick, a quiet tree diff against its rehearsal commit.
    - Golden master at steps 3–7 against `reh-base`, with that step's hook.
    - Architecture test from `13c87b6` on.
    - `base-steps` only once `9043585` is on the branch.
    - This also frees golden-master slots.
13. **Section 6's slice rule.**
    - Slice 0: recount on `9043585`, and record the stop threshold before counting.
    - Every slice must shrink on its own: no adapter moves before its port.
    - Slice 1: the two ports plus stock and shop end to end. Slice 2: `event-postings` (3 hr writes, criterion 7).
    - `rent-postings` and `accounting.service` come last.
    - Each slice reports the allowlist shrink, and a `merge-tree` against `4c4008d` with its conflict count.
14. **Ledger review for section 7**, in the table and in §4.3. Add the plan's independent step reviewer for sections 7 and 8.
15. **Round 7 and step 8's inherited items.** For each of R7-SA-8, SA-4, SA-7, AS-6, B1-1(c), AS-1 (statement line), M6-Q2 (correction path) and R6-LR-I-1, either assign it or record it as deferred in RUN-DECISIONS with one line each. The b9 code items could go to a section on a `spike/b11-r7` branch from `4c4008d`.
16. **Section 9's scope.**
    - Seed through the module services (not raw inserts), including Entitlements and a third user who can clear the hold.
    - A local storage stub for evidence.
    - A scripted walkthrough through the API for associations and real estate; PM on the existing screens.
    - A same-plot double sale.
    - `DEMO.md` says which lines have no screens.
    - State whether `sukaan-web` is in scope. If it is, give it a worktree rule and a base.
17. **Integration §4.** Add the combined hook (change 10), the Tier 1 decision (change 4), stale-entry resolution on the merged tip, the status-page generator fix, and agent-hours per model.
18. **Docs ownership.** Section 8 drafts the ADR-046 gap closure in `S8-report.md`, and the orchestrator applies it. Section 2 re-runs its table after round 8, if round 8 is opened.
