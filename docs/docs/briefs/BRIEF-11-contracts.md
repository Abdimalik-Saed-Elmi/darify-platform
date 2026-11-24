# Brief 11 contract

**Written by the orchestrator at 21:45 on 2026-11-07.** An independent reviewer checks it before any section branches. Section 1, the documentation re-baseline, was launched first because the brief says so; its edits go only to the docs repo.

## 0. Facts on the ground

- **sukaan-api `main` is `bb33179`, "Initial commit: Sukaan API baseline"**: the owner's fresh repository. `phase-0/boundaries` does not exist yet.
- **`spike/p0-boundaries-rehearsal` (`628cf7d`) is `main` plus 25 commits:** the harness, the architecture test, the one shim, and steps 3–7. It sits directly on `main`.
- **`spike/three-lines-base` (`9043585`)** is the rehearsal plus the Tier 2 tip (`a083872`, ledger-accepted, "releasable") plus two register lines. It contains no assoc and no sales code.
- **`spike/b9-integration` (`4c4008d`)** is three-lines-base plus Brief 8 and Brief 9: the assoc and sales modules, the switch, the guards, the ACL and every review fix. On that tree the golden master is 31/31, the mongo tests are 114/114 live (12 suites, 0 skipped), vitest is 1,484 passed with 0 failed, and the architecture test is 106/106.

## 1. The line (RUN-DECISIONS, the recommended reading of the brief)

**O-1. Section 4 cuts `phase-0/boundaries` from `main` and cherry-picks the rehearsal's 25 commits unchanged, as the brief says.** It runs the golden master and the architecture test at each step. It then **merges `spike/three-lines-base`** to land Tier 2.
- Brief 11 doesn't say where Tier 2 lands. Leaving the ledger-accepted PM money fixes off the only integration line would be wrong, and with no production nothing stops them.
- The rehearsal commits are already in three-lines-base, so the merge adds only Tier 2 and the two register lines.

**O-2. The assoc and sales modules stay on `spike/b9-integration` this run.** R6-0d still holds: no assoc code reaches `phase-0/boundaries` until P2-1 closes, and P2-1 is 12–21 engineer-days. Sales lands with assoc rather than splitting one integration line in two (the smaller option).

**O-3. Sections 5, 6, 7 and 8 branch now from `spike/three-lines-base` (`9043585`).** Once section 4 has merged three-lines-base, the `phase-0/boundaries` tree is identical to it. So none of these sections waits for section 4. Each merges onto `phase-0/boundaries` cleanly at the integration pass.

**O-4. Section 9 (the demo) branches from `spike/b9-integration` (`4c4008d`),** because the demo needs all three lines. Its branch is `spike/b11-demo`. Section 8's Mandate is not needed to walk the three lines.

**O-5. Tier 1.** Section 4 reports whether the Tier 1 API fixes (S1, S4, S6) are already in `main`'s initial commit. The owner's fresh baseline may already carry them.
- If they are not, section 4 lists them, with their golden-master delta, for the integration pass.
- Section 4 does not cherry-pick behaviour changes into the line unasked.

## 2. Sections

All ten sections run on **Fable**. The ledger and architecture reviewers run on **Opus**.

| # | Section | Where | Branch / output | Gate |
|---|---|---|---|---|
| 1 | Re-baseline | docs | `docs/decisions/ADR-049-…`, `b11/S1-report.md` | first |
| 2 | Close every question, rounds 1–8 | docs | `docs/decisions/ALL-QUESTIONS-CLOSED.md` | — |
| 3 | One specification | docs | `docs/spec/SUKAAN-SPECIFICATION.md` (a new file; `docs/spec/` holds the owner's PDFs, untouched) | reads 2 when ready |
| 4 | Cut `phase-0/boundaries`, land steps 3–7 and Tier 2 | api | `phase-0/boundaries` | S1 sentence |
| 5 | Kernel split | api | `spike/b11-s5-kernel` from 9043585 | S1 sentence |
| 6 | P2-1 books inversion, in slices | api | `spike/b11-s6-p21-<n>`, stacked, from 9043585 | ledger per slice |
| 7 | Step 9, the rental fields | api | `spike/b11-s7-step9` from 9043585 | S1 sentence |
| 8 | Step 8, the Management Mandate | api | `spike/b11-s8-step8` from 9043585 | S1 sentence; ledger |
| 9 | Runnable demo, plus a plain-language page | api, plus docs page | `spike/b11-demo` from 4c4008d; `docs/DEMO.md` | — |
| 10 | Dormant-machinery inventory | docs | `docs/plans/DORMANT-INVENTORY.md` | reads 1 |

**Where sections overlap:**
- **Sections 5 and 7** both touch `code-area-map.ts` and many imports. Section 7 must not move files: it moves Prisma fields and their readers only. Section 5 maps in place, per its design: "nothing moves".
- **Sections 6 and 8** both touch `books`. Section 8 adds the Mandate, which is pm. Section 6 inverts books' reads of module records. Section 8 must not add a books → pm read.
- **Section 7** moves rental fields off `Unit` onto `RentalUnit`, the minimal pm table from Brief 8 F. That table exists only on `spike/b9-integration`, not on 9043585. **Section 7 creates the pm rental role table on its own branch.** It uses the same name and collection as F's (`RentalUnit`, `pm_rental_units`) and the same fields, plus the moved rental fields, so the two reconcile when the modules land.
- **Section 8** puts `periodApportionment` on the Mandate (pm), using ADR-046's enum. Round 7 R7-0a: associations never read it. Section 8 closes ADR-046's named gap in the docs.

## 3. Rules for every section

- **Worktree:** `git -C C:\dev\sukaan-wt\three-base worktree add -b <branch> C:\dev\sukaan-wt\b11-sN <base>`, then `npm ci` and `npx prisma generate`.
- **Never:**
  - a node_modules junction;
  - `git worktree remove`;
  - `git stash`;
  - force-push, branch deletion, or a merge of another section's branch;
  - committing to `main`.
- **Commits:** `git -c user.name=abdimalik -c user.email=abdimaliksaedelmi@gmail.com commit`, with no co-author line. Push with `git push -u origin <branch>`.
- **Scripts** go only in `C:\dev\sukaan-wt\.b11-sN-scripts\`. A golden-master script refuses any port but its own. Ports: S4 27184, S5 27185, S6 27186, S7 27187, S8 27188, S9 27189, ledger 27190, architecture reviewer 27191, integration 27192.
- **Golden-master slots:** at most two runs at once. `until mkdir /c/dev/sukaan-wt/.gm-slot-1 2>/dev/null || mkdir /c/dev/sukaan-wt/.gm-slot-2 2>/dev/null; do sleep 60; done`, then `rmdir` the slot.
- **The golden master compares against `C:\dev\sukaan-wt\three-base\golden-master-out\base-steps`,** using the steps hook (`GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts`) and `--from-seed` a copy of `three-base/golden-master-out/t2-seed`.
  - Every commit must be 31/31 identical, unless the section's brief text requires a change. **Step 9 and step 8 must still be identical:** they move fields behind frozen responses.
  - Any difference is reported with the exact files, and is not fixed by changing PM behaviour.
- **The evidence rule:** a suite that can't run is not a passing suite, and any count that excludes a category names what it excludes.
  - Run every mongo suite live, with all three variables set: `TIER2_INDEX_TEST_URL`, `TITLE_TEST_URL` and `ASSOC_MONGO_TEST_URL` (which needs a `<name>_test` db).
  - Report the mongo results per suite, with skipped counts.
- **Before every commit, scan for crash-zeroed files**, meaning any file that is all NUL bytes. Never run two config-writing git commands at once (the repo config was zeroed in a crash on 2026-11-07).
- **Architecture test:** pass it on every commit. Lists only shrink, except where a section's brief says to record a snapshot of newly surfaced crossings. In that case, write a threshold before counting.
- **Questions:** take the recommended option and record one line under `## RUN-DECISIONS` in your report. Propose round 8 only for something no recommendation covers that involves money, is irreversible, or contradicts an ADR after ADR-049.
- **No secrets.** Execute nothing from any runbook.
- **Report:** `C:\dev\sukaan property\docs\briefs\b11\SN-report.md`. Docs sections edit their own output files only. **Nobody but the orchestrator commits to the docs repo.**

## 4. Integration (the orchestrator, at the end)

1. Onto `phase-0/boundaries`, after section 4: merge S5, then S8, then S7, then S6's accepted slices.
2. On the tip: the golden master, every mongo suite live (per suite, with skipped counts), full vitest, tsc, and the architecture test.
3. **Each money section (6 and 8) is ledger-reviewed before it merges.** Section 5 is architecture-reviewed before it merges.

---

## 5. Amendment 1 (22:40), after the independent contract review (`b11/CONTRACT-REVIEW.md`, 18 errors)

All 18 changes are accepted. Where the review offered options, the smaller one is taken. This amendment overrides §0–§4.

**§0 addition.** The Tier 1 API fixes S1, S4 and S6 are on no line, and each merges cleanly onto `9043585`. S2 is in sukaan-web.

**O-1, revised.**
- **Section 4 makes `phase-0/boundaries` by fast-forward:** create it at `628cf7d`, then fast-forward it to `9043585`. The rehearsal's commits stay unchanged byte for byte.
- **Section 4's evidence (review change 12):**
  - the golden master at each step 3–7 commit against `reh-base`, with that step's hook;
  - the architecture test from `13c87b6` on;
  - `base-steps` only once `9043585` is on the branch;
  - the Tier 2 delta re-verified once: `base-steps` against the step-7 output shows exactly the reviewed deltas.
- **ADR-049 is corrected** to match.

**O-5, decided.** Section 4 then merges the three Tier 1 API fix branches (S1, S4, S6), each with its golden-master result recorded. Each change must equal the fix's documented delta. Any unexplained difference holds that branch: it is not merged, and it is reported.

**O-3, revised.** The first merge onto the line is a fast-forward. The orchestrator resolves the later merges.

**Section 5 (kernel split): base and scope.**
- **Base:** branch from `345758a`, J's proof. Cherry-pick J-1 and J-3 from `23c0f2f`, but not J-2's `known-hops.ts`, which R7-GU-1 holds.
- **Build:** the kernel rules and the tenancy key, the `b082dbd` replay, the audit-writer move, K-S2 and K-C6.
- **Not this run:** K-S1 and K-S3. They overlap the files sections 7 and 8 edit, so they are recorded as deferred.
- **Do not drop `Person.userId`.** b9's `double-sale.ts:794` reads it.
- **Nothing to retire.** The port and `ruled-edges.ts` were never on the line. The ADR-019/041 port amendments are superseded, unbuilt.
- **Architecture review** before merge.

**Sections 7 and 8: who owns which fields.**
- **Section 7 (step 9)** owns the five Unit rent fields, `Unit.status` and `serviceChargeOverride`. Its fields go on a **separate 1:1 pm rental profile** (`RentalProfile`, collection `pm_rental_profiles`), leaving Brief 8 F's `RentalUnit` period table alone.
  - No declared relation to Unit.
  - Section 7 drops no Unit fields; step 13 does that.
  - Ledger review.
- **Section 8 (step 8)** owns `UnitFeeSettings` (including relaxing its unique `unitId`), `UnitType.serviceChargeRate`, the Mandate, `origin`, `fees_are_assumed` and `periodApportionment`.
  - Its first commit brings in b9's `enum PeriodApportionment` and `src/areas/core/ownership-period.ts` **byte for byte, at the same anchor**, and uses `ownersForPeriod`. There is no second implementation.
- Neither section edits the other's fields.

**Shared files.** These files are edited by more than one section, so each section runs a check-without-merge against the other sections' tips before its final commit and reports the conflicts.

| Sections | Shared files |
|---|---|
| 5 and 7 | `BuildingController`, `BuildingUnitController`, `UnitCompanyController`, `UnitTypeCompanyController`, `UnitAssignmentController`, `owner-invoice.service`, the Unit model, `area-register.ts`, `code-area-map.ts` |
| 5 and 8 | `OwnerFinanceController`, `UnitAssignmentController`, `owner-ledger.service` |

**Golden-master hooks.**
- Sections 7 and 8 each add their own cumulative hook (`phase0-through-step8.ts`; a step 9 hook that doesn't import step 8) and compare against `base-steps`.
- The orchestrator writes one combined hook at integration.

**Section 8's behaviour rule.**
- The fee comes from the Mandate active at payment time (known-bugs row 9).
- `whole_period` reproduces today's attribution, M6 and M10 included.
- The `pro_rata` path exists, but no seed or backfill sets it.
- Mandate Unit Events must not change the Unit History screen's output.
- Section 8 drafts ADR-046's gap closure in its report, **covering both sentences that still carry R6-0b's fallback**. The orchestrator applies it.
- **Deferred to the next run** (RUN-DECISIONS): M6-Q2's correction path, and the underlying question behind R6-LR-I-1. B1 already built the disclosure.

**Section 6 (P2-1): the slice rule.**
- **Slice 0:** a recount on `9043585`, with a stop threshold written before counting.
- **Every slice must shrink the allowlist on its own.** No adapter moves before its port.
- **Slice 1:** the two ports, with stock and shop end to end.
- **Slice 2:** event-postings.
- **Last:** rent-postings and accounting.
- **Each slice reports** its allowlist shrink and a `merge-tree` against `4c4008d`, with the conflict count.
- Ledger review per slice.
- **P2-1 will not close this run,** so assoc stays off the line (R6-0d).

**Section 11 (new), the round 7 build items.**
- Branch `spike/b11-r7` from `4c4008d`, on Fable.
- **Build:**
  - R7-SA-8: the shared-owner rule applies only when location and plot identity don't distinguish the chains, measured on the reviewer's books with P11/P12 still caught;
  - R7-SA-4: a downward correction with `acknowledgeShortfall` and an alarm;
  - R7-SA-7: forfeiture needs no open hold, but not a full chain;
  - R7-AS-6: an append-only budget cancellation, refused once a LevyRun exists;
  - R7-B1-1(c): hide pre-handover Invoices from the tenant portal;
  - R7-AS-1: the shortfall on the association statement.
- **Ledger review** for SA-4, AS-6 and AS-1.
- **Docs (orchestrator):** R7-SW-2's ADR-008 amendment, and R7-GU-1's Phase 1 task.

**Section 9 (demo): scope.**
- **Seed through the module services,** not raw inserts. That includes Entitlements and a third user who can clear a hold.
- **A local storage stub** for evidence uploads, with no credentials.
- **Walkthroughs:** a scripted API walkthrough for association and real estate; PM on its existing screens.
- **A refused same-plot double sale.** Both units need title chains with qualifying evidence, so the refusal is a real hold and not NO_TITLE_CHAIN.
- **The handover buyer** needs an owner login, all pre-transfer rent settled, and a sole buyer.
- **`docs/DEMO.md`** says which lines have no screens yet.
- **sukaan-web is NOT in scope** this run (the smaller option).

**Integration (§4), added:**
- the combined hook;
- Tier 1 (O-5);
- stale-entry resolution on the merged tip;
- the status-page generator fix (section 10);
- agent-hours per model.
- **Section 2 re-runs its table if round 8 is opened.**
