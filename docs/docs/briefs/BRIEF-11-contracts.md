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
