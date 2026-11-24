# Brief 11, section 1 — the re-baseline: report

**Date:** 2026-11-07. **Model:** Fable, one agent, no subagents. **Docs only; nothing committed; no runbook executed; `copyData.js` not opened.**
**Decision file:** `C:\dev\sukaan property\docs\decisions\ADR-049-no-production-re-baseline.md` (the full three lists with reasoning and reactivation triggers).

## Reactivation triggers (named once, used below)

- **T-IMPORT:** the first time real data (the client's spreadsheets, or an export of the predecessor's database) is imported into a database this system serves.
- **T-UPGRADE:** the first deploy of this system to a machine or database that already holds records written by an earlier build of this system.
- **T-OBJECTS:** the first time a bucket this system serves holds objects uploaded under the old `public-read` code.

## 1. VOID (19 items)

| # | Item | Source |
|---|---|---|
| V1 | Gate item 3: Tier 1 deployed, three working days in production | plan gate table; ADR-017 §1–2; ADR-034 |
| V2 | Gate item 8: cut `phase-0/boundaries` only after item 3 | plan; ADR-048 |
| V3 | ADR-048's hold on steps 8 and 9 ("wait for the baseline") and condition 4 (redo where the baseline contradicts) | ADR-048 |
| V4 | ADR-048's "redone wherever the baseline contradicts" clause of the cut-and-replay | ADR-048 |
| V5 | Round 2 Q5's snapshot gate (law, client contracts) | round 2 answers; ADR-039; gate item 6 |
| V6 | Round 2 Q1 (server commands S1–S7) and Q4 (read-only production user, anonymiser operator) | round 2; ADR-036; ADR-047 |
| V7 | ADR-036 in full (hot-fix on `aebf690`, `release/tier1-live`, `fix/s2-proxy-image-served`, outside-observed refusals, bake clock) | ADR-036; bake log; TIER-1-fixes |
| V8 | ADR-017 §1–4 (deploy before the cut, bake, emergency log with recapture, one cutover) | ADR-017; plan "Emergency fixes" |
| V9 | ADR-037 as a cutover (pull `server-skyproperty` forward, switch origin, release, bake over a month-end) | ADR-037; BASELINE-CUTOVER-plan |
| V10 | Step 1b as a gate; gate item 6 (anonymisation approved before the snapshot) | ADR-035; ADR-013; ADR-016; plan |
| V11 | The cutover rehearsal (golden master once on the snapshot; ADR-040 H3; mask register R2's "at the rehearsal") | ADR-013; ADR-016; ADR-040 |
| V12 | "Tier 2 lands in the separate baseline cutover" (gate item 4's placement) | ADR-034; ADR-037; gate item 4 |
| V13 | "Production bucket unconfirmed until Q1 S7", its listing re-check, the ACL script's production dry run as a precondition of item 9 | ADR-047(b); gate item 9; b9 AC-report §7 |
| V14 | ADR-047(c) "Tier 2 if Q1 shows more than one API instance" | ADR-047 |
| V15 | "Has anyone pressed Run now since 2 September" and the two-months-of-no-invoices worry | ADR-047; round 2 item 6; runbook step 7; SCHEDULER-in-production |
| V16 | R5-D-7 Vercel pre-flight; R5-D-2 restart by id; R5-D-5 demo-login count in production; round 4's droplet-bound "still waiting" items | rounds 4, 5; runbook |
| V17 | Round 7 R7-G-1 ("G stays unstarted; the baseline is exactly what they need") | round 7 answers; superseded by ADR-049 |
| V18 | The 1st–3rd-of-month deploy blackout | ADR-036; cutover plan 1.7; runbook step 1 |
| V19 | THREE-LINE-COMPLETION-PATH's gate chain "Tier 1 deployed → cut → kernel split → steps 3–7" and "0% deployed, failing since 6 October" | that plan |

## 2. DORMANT (16 items; code stays, gate comes off the path)

| # | Item | Reactivates on |
|---|---|---|
| D1 | `UNIQUENESS_CUTOFF` and `RELEASE_WINDOW_START` (`src/config/uniqueness-cutoff.ts`; `indexes-up` refusals; cutover plan §7.1) | T-IMPORT or T-UPGRADE (on a fresh DB, T = W = the instant before the first write) |
| D2 | The partial unique indexes (receipt-number unique on `FinancialPayment` by cutoff; index script not `db push`) | T-IMPORT or T-UPGRADE |
| D3 | The A3 duplicate survey (A3/A4 queries; cutover plan §2) | T-IMPORT |
| D4 | The counter-floor survey (`scripts/counter-floor-survey.ts`; Q4-3 sanity bound; Q4-7 "all three before release") | T-IMPORT |
| D5 | The gateway-overpayment / R5-A2-2 survey (`scripts/gateway-overpayment-survey.ts`; cutover plan §2 A7) | T-IMPORT |
| D6 | The data remediation operation (duplicates documented, never renumbered) | T-IMPORT |
| D7 | The anonymisation procedure and anonymiser; ADR-038's domain report; ADR-039's one-snapshot rule | first copy of real data made for testing (at or after T-IMPORT); the domain report at T-IMPORT |
| D8 | The release window | T-UPGRADE |
| D9 | The ACL-change script for already-public objects (`scripts/b9-ac-private-acl-batch.ts`, `src/lib/private-acl-plan.ts`; R7-AC-4's separate approvals) | T-OBJECTS |
| D10 | The Tier 1 bake log and "live only when observed from outside" | T-UPGRADE, re-pointed at this system's URL |
| D11 | Cutover plan surveys A1–A2 and the index inventory (`db push` drops hand-made indexes) | T-UPGRADE |
| D12 | "One cutover, rehearsed first", the emergency-fix log, the month-end blackout | T-UPGRADE |
| D13 | ADR-021's restore-from-backup rehearsal for the collection rename | T-UPGRADE |
| D14 | Step 9's cached-count report against **real** counts (the check itself runs now on the seed) | T-IMPORT |
| D15 | P2-1 criterion 4's "dedicated P2-1 snapshot" (runs now on seed plus fixtures) | T-IMPORT |
| D16 | `sukaan-api`/`sukaan-web` deploy workflows stay disabled (not a gate; hygiene) | a chosen deploy target |

## 3. UNCHANGED (15 items)

U1 golden master (ADR-013/016, `GM_BEFORE_EXERCISE`, step leaves it identical, Tier 2 changes it by its delta) · U2 mask register (cap ten, four used) · U3 ADR-048 conditions 1–3 until the cut · U4 architecture test, non-weakening rule, shrink-only allowlists, snapshots · U5 step 9's before/after cached-count check on the seed (Waberi Heights 12 vs 42 is a seed fact) · U6 ledger review of money, independent reviewer, independent contract review · U7 Tier 1 and Tier 2 fixes **as code** (S1, S2, S4, S6; M1 re-cut, M2, M3, M4 alarm, M9, F1, S2 R2/R3, C5) · U8 Phase 1 and 2 backlogs (S3, F2/R7/R9, O1, ADR-008 wind-down, P2-1, ADR-045 controls) · U9 private ACL with signed URLs for new title evidence · U10 gate item 9 and R7-AC-1, R7-AS-4, R7-SA-11 **as gates on the first real data** (now gate rows 9–12) · U11 pre-registered thresholds · U12 ADR-030 soft-deleted rows in backfills · **U13 rotate the four leaked database credentials (ADR-047(a)) — not superseded, stays on the owner's list** · U14 evidence rules · U15 ADR-018, ADR-021, ADR-033.

## Files edited (all under `C:\dev\sukaan property\docs\`)

**Created:** `decisions\ADR-049-no-production-re-baseline.md`; `briefs\b11\S1-report.md` (this file).

**Amendment line appended (dated, pointing to ADR-049):** `decisions\ADR-013`, `ADR-016`, `ADR-017`, `ADR-021`, `ADR-034`, `ADR-035`, `ADR-036`, `ADR-037`, `ADR-038`, `ADR-039`, `ADR-040`, `ADR-047`, `ADR-048`; `questions\PHASE-0-answers-round-7.md` (R7-G-1 superseded); `questions\PHASE-0-answers-round-2.md` (Q1/Q4/Q5 void, credential item stands).

**Gate table amended (`plans\PHASE-0-plan.md`):** header amendment; rows 3, 6, 8 marked VOID; rows 4, 7, 9 re-worded; rows 10–12 added (R7-AC-1, R7-AS-4, R7-SA-11 as first-real-data gates); step 1b and "Emergency fixes after the baseline" annotated.

**Superseded header prepended (one line, nothing deleted):** `ops\DROPLET-RUNBOOK.md` (SERVER sections = predecessor; steps 5, 6, 9, 10, 11 still live), `ops\DROPLET-RUNBOOK-review.md`, `plans\BASELINE-CUTOVER-plan.md`, `plans\TIER-1-bake-log.md`, `findings\DEPLOY-PATH.md`, `findings\WEB-APP-HOSTING.md`, `findings\SCHEDULER-in-production.md`, `findings\UNIQUE-INDEX-cutover-check.md`, `findings\M2-M3-historical-survey.md`, `plans\THREE-LINE-COMPLETION-PATH.md` (in part).

**Dormant/note header prepended (not superseded):** `plans\ANONYMISATION-procedure.md` (dormant, D7), `plans\PHASE-0-mask-register.md` (unchanged, U2), `findings\TIER-1-fixes.md`, `findings\TIER-2-deltas.md`, `plans\KERNEL-SPLIT-design.md`, `plans\PHASE-1-tasks.md`, `plans\PHASE-2-prerequisites.md`.

**Not touched:** `BRIEF-11-progress.md` (the orchestrator's), `RUN-DECISIONS.md` (one entry recommended below), anything under `Backend/`, `Frontend/`, `scripts/`.

## The gate-open sentence for each waiting section

- **Section 4 (cut `phase-0/boundaries`, land steps 3–7):** ADR-049 (2026-11-07) voids gate items 3 and 8 and ADR-048's deploy-bound cut, so `phase-0/boundaries` may be cut now and `spike/p0-boundaries-rehearsal` (`628cf7d`) cherry-picked onto it unchanged, with the architecture test and the golden master on every step as the only gates.
- **Section 5 (kernel split):** ADR-049 (2026-11-07) removes the deploy behind KERNEL-SPLIT-design's "the build waits for `phase-0/boundaries`", so the split may be built the moment section 4 has cut the branch, gated by the architecture test, the golden master and the non-weakening rule only.
- **Section 7 (step 9, rental fields):** ADR-049 (2026-11-07) voids ADR-048's "steps 8 and 9 wait for the production baseline" and supersedes R7-G-1, so step 9 may start now with no snapshot, gated by an unchanged golden master, the architecture test, the ledger review and the before-and-after cached-count report on the seed (ADR-040 H10).
- **Section 8 (step 8, Management Mandate):** ADR-049 (2026-11-07) voids ADR-048's "steps 8 and 9 wait for the production baseline" and supersedes R7-G-1, so step 8 may start now with no snapshot, gated by an unchanged golden master, the architecture test and the ledger review, its backfill and `origin`/`fees_are_assumed` counts reported from the seed.

## Things in Brief 11 that rest on a wrong or missing fact

1. **"Started fresh" is true of the repository and the data, not the code.** `DEPLOY-PATH.md` §"One-line answer": `sukaan-api` is one squashed commit whose tree is identical to `aksitsinc/server-skyproperty` at `14553b0` minus `copyData.js`. So every defect in `EXISTING-DEFECTS.md` and every Tier 1/Tier 2 fix is still real for this system. The brief's "what does not change" list is right, but it should include the fixes themselves: only their *shipping* was production-bound.
2. **Section 4 assumes the rehearsal is "exactly what this branch would be", and it is not complete.** `spike/p0-boundaries-rehearsal` `628cf7d` holds harness r4 + architecture test + one shim + steps 3–7 + `LEASE_RENEWED` (`BRIEF-6-progress.md` 23:44, 00:19). It holds **no Tier 2** (`spike/tier2-release-candidate` `352e869`, ledger: RELEASABLE once at-release steps run). Gate item 4 put Tier 2 into the now-void cutover, and the brief never says where Tier 2 lands. Tier 2 changes the golden master while steps 3–7 must leave it unchanged, so order matters. **Recommended default for `RUN-DECISIONS.md`:** land Tier 2 on `phase-0/boundaries` after steps 3–7, each fix as its own commits with its reviewed delta re-verified on the branch; its at-release surveys are dormant (D3–D5). Recorded in ADR-049 as an open point, not decided.
3. **Section 1's example "gate item 3 and item 8" understates the set.** Gate item 6 (anonymisation approval) and step 1b are also void, and item 9's "production bucket confirmed / production dry run" had to be re-worded rather than kept verbatim. Done above.
4. **Round 7's three release gates were not yet in the gate table.** The round 7 answers said "goes in the gate list beside the ACL blocker as a named gate item"; the table had only item 9. Rows 10–12 now exist, which is what the brief's "keep ... in the gate table" needs to be true.
5. **The status page (`scripts/status/generate.mjs`, Brief 8 J) headlines "DEPLOYS HAVE BEEN FAILING SINCE 2026-10-06"**, computed from `DEPLOY-PATH.md`'s Actions table and the bake log. Both documents are now superseded as the predecessor's. The brief's "regenerated status page" will reproduce a predecessor fact unless the generator is re-pointed; that is code under `scripts/`, which this section did not touch. Flag for the integration pass.
6. **Section 6 (P2-1) acceptance criterion 4 names "a dedicated P2-1 snapshot".** There is none to take; the criterion already names the alternative (demo seed plus fixtures for every document type). Annotated in `PHASE-2-prerequisites.md`; section 6 should run on that alternative.
7. **The credential count is right.** The brief says four; `DROPLET-RUNBOOK.md` step 3 confirms "four different `user:password@cluster` strings on four Atlas clusters". It stays on the owner's list (U13), and the runbook header now says which steps are still live for it (5, 6, 10, 11).

## Summary (8 lines)

1. ADR-049 written: 19 void, 16 dormant, 15 unchanged items, each named with its source; dormant items carry one of three exact reactivation triggers (T-IMPORT, T-UPGRADE, T-OBJECTS).
2. Nothing deleted; 13 ADRs, two answer files and the plan carry dated amendment lines pointing to ADR-049.
3. Gate table: items 3, 6, 8 void; 4, 7, 9 re-worded; rows 10–12 added for R7-AC-1, R7-AS-4, R7-SA-11 as first-real-data gates; R7-G-1 recorded as superseded.
4. Ten operational documents carry a one-line "Superseded" header naming the predecessor system; seven more carry a dormant/unchanged note; the anonymisation procedure is dormant, the mask register unchanged.
5. The credential leak is not superseded: four credentials, runbook steps 5, 6, 10, 11 still live, on the owner's list.
6. Sections 4, 5, 7 and 8 each have their one-sentence gate-open statement above; the gates that remain are the golden master, the architecture test and the ledger/independent reviews.
7. One thing the brief does not decide: where Tier 2 lands now that the cutover is void; a default is recorded in ADR-049 for `RUN-DECISIONS.md`.
8. One thing the brief will get wrong unless fixed in code: the status page generator still computes a predecessor deploy headline from superseded findings.
