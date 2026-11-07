# ADR-049 — There is no production: the re-baseline

**Date:** 2026-11-07
**Status:** accepted (Brief 11, section 1; the owner's instruction in `docs/briefs/BRIEF-11.md`)
**Amends:** ADR-013, ADR-016, ADR-017, ADR-021, ADR-034, ADR-035, ADR-036, ADR-037, ADR-038, ADR-039, ADR-040, ADR-047, ADR-048, and the gate table of `docs/plans/PHASE-0-plan.md`. **Supersedes** round 7's R7-G-1.
**Deletes:** nothing. Every script, survey, index design and runbook named below stays in the repository.

## The fact

This system has **no production**. No deployment, no Vercel project, no server, no database holding anyone's records. The owner started it fresh in a new GitHub repository (`sukaan-api`, `sukaan-web`). The `server-skyproperty` droplet, its hostnames (`property.skynova.dev`, `property.elitews.so`, `188.166.79.112`), its pm2 processes, its Atlas clusters, its Spaces buckets and its GitHub Actions deploy history all belong to the **predecessor system**, `aksitsinc/server-skyproperty` and `aksitsinc/fr-skyproperty`.

One nuance, so nobody over-reads "fresh": the **code** is not fresh. `sukaan-api` is a squashed copy of the predecessor's tree at `14553b0` minus `copyData.js` (`docs/findings/DEPLOY-PATH.md`). Every defect in `EXISTING-DEFECTS.md` is still in this code, and every fix for one is still needed. What does not exist is **data**: no historical rows, no issued receipt numbers held by customers, no public objects in a bucket this system serves, no live process to restart. That is the only thing this ADR changes.

Four days of planning (ADR-013 to ADR-048, rounds 1 to 7) assumed a live predecessor deployment was *this* system's production and that Phase 0 had to reach it without altering what customers already held. Everything built to protect that data is sorted below into three piles.

## The three piles

**VOID.** Exists only to protect production data that does not exist. The gate comes off; the text stays as history with an amendment line.

**DORMANT.** The code or procedure stays in the repository, unchanged and tested; the gate comes off the path **now**; the exact condition that puts it back on the path is recorded here. Nothing dormant is deleted. Section 10 of Brief 11 writes the full inventory (what each does, how long to reactivate).

**UNCHANGED.** Never depended on production. Nothing in this pile relaxes.

### Reactivation triggers used below

- **T-IMPORT:** the first time real data (the client's spreadsheets, or any export of the predecessor system's database) is imported into a database this system serves.
- **T-UPGRADE:** the first deploy of this system to a machine or database that already holds records written by an earlier build of this system (the first upgrade of a live installation).
- **T-OBJECTS:** the first time a bucket this system serves holds objects that were uploaded under the old `public-read` code (only possible if the predecessor's uploads are migrated in).

---

## 1. VOID

| # | Item | Where | Why it is void |
|---|---|---|---|
| V1 | **Gate item 3:** Tier 1 hot-fixed on `main`, deployed, three working days in production | `PHASE-0-plan.md` gate table; ADR-017 §1–2; ADR-034 Tier 1 | There is no deploy target and no bake clock. The four fixes (S1, S2, S4, S6) stay as **code** (UNCHANGED, U7) |
| V2 | **Gate item 8:** `phase-0/boundaries` is cut only **after** item 3 | gate table; ADR-048 "Gate item 8 still governs when the branch is cut" | The deploy it waited for cannot happen. The branch may be cut now |
| V3 | **ADR-048's hold on steps 8 and 9** ("they wait for the baseline") and **condition 4** (work redone where the production baseline contradicts it) | ADR-048 Considered options; condition 4 | The baseline is an anonymised snapshot of production. There is nothing to snapshot, so the gate could never open on its own terms. Conditions 1–3 stay as discipline until the cut (U3) |
| V4 | **ADR-048's cut-and-replay** ("when it is cut, the spike work is replayed onto it, and redone wherever the baseline contradicts it") | ADR-048 "What changed" | The replay happens (section 4 cherry-picks the rehearsal); the "redone where the baseline contradicts" clause is void |
| V5 | **Round 2 Q5's snapshot gate** (which data-protection law applies; whether client contracts permit testing use of their data) | `PHASE-0-answers-round-2.md` "What is left for the human" item 4; ADR-039 Status; gate item 6 | It gated taking a snapshot of real client data. No data, no snapshot, no gate. Q5 returns as a real question at T-IMPORT, about the import itself, not about a snapshot |
| V6 | **Round 2 Q1** (the server commands S1–S7, the pm2 id, the checkout HEAD, what serves the web app) and **Q4** (a read-only production user, who operates the anonymiser) | round 2 answers; ADR-036; ADR-047(b),(c); `DROPLET-RUNBOOK.md` steps 2–3 | They describe the predecessor's server and database |
| V7 | **ADR-036 in full:** Tier 1 as a hot-fix on the live code `aebf690`, `release/tier1-live`, `fix/s2-proxy-image-served`, the three outside-observed refusals, the bake clock | ADR-036; `TIER-1-bake-log.md`; `TIER-1-fixes.md` "deploy, then bake" | The live code is the predecessor's. The fixes stay in `sukaan-api` (U7) |
| V8 | **ADR-017 §1–4:** security fixes deployed before the branch is cut; three-day bake before the baseline; emergency fixes merged with the baseline recaptured and logged in `PHASE-0-emergency-log.md`; Phase 0 reaches production as one cutover after the rehearsal | ADR-017; plan "Emergency fixes after the baseline" | Every clause is about a live deployment. The *principle* "one cutover, rehearsed first" returns as DORMANT D12 at T-UPGRADE |
| V9 | **ADR-037 in full as a cutover:** survey → cutoff → remediation → pull `server-skyproperty` forward → switch origin → release → bake across a month-end | ADR-037; `BASELINE-CUTOVER-plan.md` | It moves the predecessor's droplet from `aebf690` to the Sukaan baseline. There is no droplet. Its data machinery is DORMANT (D1–D6) |
| V10 | **Step 1b** (capture the baseline on the anonymised production snapshot) **as a gate**, and gate item 6 (anonymisation approved before the snapshot) | ADR-035; ADR-013; ADR-016 "once, at the cutover rehearsal"; plan "Step 1 is split" | No snapshot. The golden master's baseline **is the demo seed run** (`base-steps`, `t2-seed`, RUN-DECISIONS H-1). The anonymiser is DORMANT (D7) |
| V11 | **The cutover rehearsal** (the golden master run once on the snapshot; ADR-040 H3's frozen instant and the ledger's pseudonym-chosen Owners; mask register R2's "at the rehearsal" clause) | ADR-013; ADR-016; ADR-040 H1, H3; mask register | Nothing to rehearse against. The register itself is UNCHANGED (U2) |
| V12 | **ADR-034 Tier 2 "lands in the separate baseline cutover"**, and gate item 4's "lands in the cutover after a data-remediation operation" | ADR-034 Status; ADR-037; gate item 4 | No cutover. **Where Tier 2 now lands is not decided by this ADR**; see the open point at the end |
| V13 | **ADR-047(b) "the production bucket is unconfirmed until Q1 S7"**, the bucket-listing re-check on it, and **the production dry run of the ACL-change script** as a precondition of gate item 9 | ADR-047(b); gate item 9; `b9/AC-report.md` §7, R7-AC-4 | The bucket is the predecessor's. The script itself is DORMANT (D9). Gate item 9 is re-worded as a first-real-data gate (U10) |
| V14 | **ADR-047(c) "Tier 2 if Q1 shows more than one API instance"** (the per-process token blacklist) | ADR-047(c) | Q1 is void. F2/R7/R9 stay a Phase 1 item (UNCHANGED, U8) |
| V15 | **"Has anyone pressed Run now since 2 September?"** and the two-months-of-no-invoices worry | ADR-047 "Left for the human"; round 2 item 6; `DROPLET-RUNBOOK.md` step 7; `SCHEDULER-in-production.md` | A question about the predecessor's operations. O1 (the scheduler is commented out in this code) stays a Phase 1 decision (U8) |
| V16 | **Round 5 R5-D-7's Vercel pre-flight check**, R5-D-2's restart-by-id, R5-D-5's demo-login count in production, and the round-4 "still waiting on the human" items that name the droplet | round 4 and 5 answers; runbook pre-flight, steps 1–3, 7, 12–17 | Predecessor infrastructure |
| V17 | **Round 7 R7-G-1** ("G stays unstarted; ADR-048 holding is correct; the baseline is exactly what they need") | `PHASE-0-answers-round-7.md` | Superseded by this ADR. The answer assumed a production baseline exists. Steps 8 and 9 start now (sections 7 and 8 of Brief 11) |
| V18 | **The "not between the 1st and 3rd of a month" deploy rule** | ADR-036; cutover plan 1.7; runbook step 1 | No live month-end run to protect. Returns with D12 at T-UPGRADE |
| V19 | **`THREE-LINE-COMPLETION-PATH.md`'s gate chain** "Tier 1 deployed → boundaries branch cut → kernel split → steps 3–7", and its "0% deployed, deploy path failing since 6 October" | that plan §"The sequence" | Rests on the deploy. The engineering estimates in it are unaffected |

## 2. DORMANT

Each row: what stays, and the exact condition that puts the gate back on the path.

| # | Item | Where it lives | Reactivates on |
|---|---|---|---|
| D1 | **`UNIQUENESS_CUTOFF` (T) and `RELEASE_WINDOW_START` (W)**: `src/config/uniqueness-cutoff.ts`, the `indexes-up` refusals (no default, explicit zone, T not in the future, T = W), cutover plan §7.1 | `TIER-2-deltas.md` A-3 items 1–3; `BASELINE-CUTOVER-plan.md` §3, §7.1 | **T-IMPORT or T-UPGRADE.** On a fresh database the operator sets T = W = the instant before the first write; the *partial-by-cutoff* meaning of T has nothing to partition until historical rows exist. Section 10 inventories whether the index can simply be full; nothing changes now |
| D2 | **The partial unique indexes** (the receipt-number unique on `FinancialPayment` with `partialFilterExpression` by cutoff; the index script rather than `db push`; ADR-001's raw-index provision) | ADR-037; `UNIQUE-INDEX-cutover-check.md`; `scripts/indexes-up.ts` | **T-IMPORT** (imported rows may hold duplicate receipt numbers that customers already hold) or **T-UPGRADE** |
| D3 | **The A3 duplicate survey** (A3/A4 queries, cutover plan §2) | `M2-M3-historical-survey.md`; `BASELINE-CUTOVER-plan.md` §2 | **T-IMPORT:** run it on the imported data before the receipt index is built |
| D4 | **The counter-floor survey** (`scripts/counter-floor-survey.ts`, `src/lib/counter-floor-survey.ts`; Q4-3's sanity bound that blocks release; Q4-7 "all three close before release, condition 5 not waivable") | `TIER-2-deltas.md` A-3 item 2; round 4 Q4-3, Q4-7 | **T-IMPORT:** floors are set from the imported receipts and invoices. On a fresh database every floor is 0 |
| D5 | **The gateway-overpayment / R5-A2-2 survey** (`scripts/gateway-overpayment-survey.ts`, `src/services/financial/gateway-overpayment-survey.ts`; cutover plan §2 A7) | `TIER-2-deltas.md` A-7; round 5 R5-A2-2; RUN-DECISIONS A-1, A-5 | **T-IMPORT:** counts Invoices already in the pre-C5 state. None exist until real Invoices do |
| D6 | **The data remediation operation** (historical duplicates documented and left alone; issued numbers never renumbered) | ADR-037 §3; cutover plan §4 | **T-IMPORT** |
| D7 | **The anonymisation procedure and anonymiser** (`ANONYMISATION-procedure.md`, `anonymise-snapshot.ts` sketch; ADR-038's domain report; ADR-039's one-snapshot rule and key destruction) | ADR-013, ADR-038, ADR-039; `ANONYMISATION-procedure.md` | **The first time a golden-master run or any test is to be made on a copy of real data** (at or after T-IMPORT). ADR-038's domain report runs at T-IMPORT on the imported owner emails, before ADR-022/ADR-024 linking is trusted |
| D8 | **The release window** (the operational window in which `indexes-up` runs; cutover plan §7) | `BASELINE-CUTOVER-plan.md` §7 | **T-UPGRADE** |
| D9 | **The ACL-change script for already-public objects** (`scripts/b9-ac-private-acl-batch.ts`, `src/lib/private-acl-plan.ts`; dry run by default; `--apply --confirm-bucket`, `--rekey`, `--delete-old` as separate approvals, R7-AC-4) | `b9/AC-report.md` §7; RUN-DECISIONS AC-7 | **T-OBJECTS.** New uploads of title evidence are already private (U9); there is nothing public to flip until old objects are brought in |
| D10 | **The Tier 1 bake log** (`TIER-1-bake-log.md`: before-probes, after-probes, the outside-observed refusals that start a clock) | `TIER-1-bake-log.md`; ADR-036 | **T-UPGRADE**, re-pointed at this system's own URL. The *idea* (a fix counts as live only when observed from outside) is sound for any future deploy |
| D11 | **The cutover plan's surveys A1–A2 and the index inventory** ("list every index on every collection first", because `db push` drops hand-made indexes silently) | `BASELINE-CUTOVER-plan.md` §0.5, §2 | **T-UPGRADE** |
| D12 | **"One cutover, rehearsed first", the emergency-fix log, and the month-end deploy blackout** | ADR-017 §3–4; ADR-036; cutover plan 1.7 | **T-UPGRADE** |
| D13 | **ADR-021's conditions on the collection rename** (nothing outside the repo reads collection names; the four maintenance scripts change in the same commit; a restore-from-backup rehearsal passes) | ADR-021; plan "Moved out of Phase 0" | The first two are trivially true on a fresh system; the **restore-from-backup rehearsal** reactivates at **T-UPGRADE** (there must be a backup to restore) |
| D14 | **Step 9's "disagreements are reported, not corrected"** for cached counts against **real** data (ADR-040 H10) | plan step 9 | The check itself runs **now** on the seed (U5; Waberi Heights `totalUnits: 12` vs 42 is a seed fact). The report against real counts reactivates at **T-IMPORT** |
| D15 | **P2-1 acceptance criterion 4's "dedicated P2-1 snapshot"** | `PHASE-2-prerequisites.md` criterion 4, 6 | The criterion runs now on the demo seed plus fixtures covering every document type (the alternative the criterion already names). A snapshot-based run reactivates at **T-IMPORT** |
| D16 | **The `sukaan-api` / `sukaan-web` deploy workflows stay disabled** (ADR-036; R5-D-3) | repo `.github/workflows` | Not a gate. Hygiene that stands until there is a target to deploy to, chosen on purpose |

## 3. UNCHANGED

| # | Item | Why it never depended on production |
|---|---|---|
| U1 | **The golden master** (ADR-013's three-step comparison, ADR-016's data-not-bytes rule, `GM_BEFORE_EXERCISE`, a Phase 0 step leaves it identical, a Tier 2 fix changes it by exactly its reviewed delta) | It pins current behaviour so a refactor cannot quietly alter it. Its baseline is the demo seed run, which is what every gate run so far has used |
| U2 | **The mask register** (ADR-016, ADR-040 H1–H2: cap of ten, four used, invoice and receipt numbers compared not masked) | It governs the comparison, not the data source. Only R2's "at the rehearsal" clause is void (V11) |
| U3 | **ADR-048 conditions 1–3** (spike branches only, nothing merged except ADR-048's amendment, golden master green on every commit, each piece revertible) until `phase-0/boundaries` is cut | Working discipline, not data protection |
| U4 | **The architecture test** (ADR-020, ADR-041, the non-weakening rule, snapshots and shrink-only allowlists, ADR-011) | Build-time structure |
| U5 | **Step 9's before-and-after cached-count check** (ADR-040 H10) on the seed; the standing instruction about Waberi Heights | The drift is in the seed |
| U6 | **Ledger review of every money change; the independent reviewer who did not build it; the independent contract review before sections branch** (Brief 11 handover) | Review discipline |
| U7 | **The Tier 1 and Tier 2 fixes as code** (S1, S2, S4, S6; M1 re-cut, M2, M3, M4 alarm, M9, F1, S2 R2/R3; C5; the reconcile alarm; their red/green tests and reviewed deltas) | The defects are in this code. Only *where and when they ship* was production-bound (V1, V7, V12) |
| U8 | **Phase 1 and Phase 2 backlogs** (S3 manager scope, F2/R7/R9, O1 scheduler, ADR-008 wind-down, P2-1 inversion, ADR-045's four controls) | Behaviour and structure work |
| U9 | **Private ACL with signed URLs for new title-evidence uploads** (`spike/b9-ac-private-acl`, R6-H-6) | Protects third-party identity documents from the first real upload |
| U10 | **Gate item 9 and the three round-7 release gates, as gates for the first real data:** private ACL (R6-H-6), R7-AC-1 (witness ID scans role-scoped), R7-AS-4 (association money that is not a levy), R7-SA-11 (`coordinateDecimals` sent by the web form) | They protect real third-party data and real money, not a production server. They are not gates on cutting the branch or on any Phase 0 step; they are gates on **using the module with real data** |
| U11 | **Pre-registered thresholds** (Q4-14, R5-0, R7-GU-1's 20 vs 37) and "measured before anything is built" | Method |
| U12 | **ADR-030** (soft-deleted rows are included in backfills, counts reported live and deleted separately) | Correctness of the backfill on any data, seed included |
| U13 | **ADR-047(a): rotate the four leaked database credentials** in the predecessor repository's `copyData.js` history (four `user:password@cluster` strings on four Atlas clusters, one belonging to somebody else; runbook step 10, R5-D-1) | A new repository does not un-leak them. If the clusters exist, anyone who cloned the predecessor repository can reach them. **Not superseded. Stays on the owner's list** |
| U14 | **Evidence rules** (a suite that cannot run is not passing; counts name what they exclude; database suites run live and are reported separately) | Method |
| U15 | **ADR-018** (existing API responses are frozen), **ADR-021** (no rename in Phase 0), **ADR-033** (commit order) | Structure rules on the code, which is the predecessor's code |

---

## What changed because of it

- `phase-0/boundaries` may be cut now (Brief 11 section 4). Steps 8 and 9 may start now (sections 7 and 8). The kernel split may be built as soon as the branch exists (section 5). The only gates on any of them are U1, U3, U4 and U6.
- The golden master's baseline is, and was always in practice, the demo seed run. No step waits for a snapshot.
- Gate items 3, 6 and 8 are void; items 4 and 9 are re-worded; items 10–12 (R7-AC-1, R7-AS-4, R7-SA-11) are added as first-real-data gates. See the gate table.
- The operational documents that describe the predecessor's server carry a one-line "Superseded" header. None is deleted.
- Brief 11 section 10 writes the dormant inventory from §2 above, with the time to reactivate each.

## One open point this ADR does not decide

**Where Tier 2 lands.** Gate item 4 and ADR-034/037 put the Tier 2 stack (`spike/tier2-release-candidate` `352e869`, judged RELEASABLE by the ledger once the at-release steps are done) into a cutover that is now void. The rehearsal branch that section 4 cherry-picks does **not** contain Tier 2. Tier 2 changes the golden master (by reviewed deltas) while Phase 0 steps must leave it unchanged, so ordering matters. The sensible default is: land Tier 2 on `phase-0/boundaries` as its own commits **after** steps 3–7, each with its reviewed delta re-verified on the branch, and treat its at-release surveys as D3–D5 (dormant). This is recorded here as a default for `RUN-DECISIONS.md`, not decided, because Brief 11 does not name it.

**Decided (Brief 11 contract amendment 1, 2026-11-07): where Tier 2 lands.**
- `phase-0/boundaries` is fast-forwarded to the rehearsal `628cf7d` (steps 3–7, its commits unchanged byte for byte), then to `spike/three-lines-base` `9043585`. That second step lands the Tier 2 stack `a083872`, the ledger-accepted tip that supersedes `352e869` cited above, plus its two register lines.
- **Why a fast-forward rather than re-cherry-picked commits:** sections 5–8 branch from `9043585`, and their merges onto the line stay clean only if `9043585` is an ancestor of it.
- The Tier 2 delta is re-verified once on the branch.
- **The section 5 gate sentence is amended to:** section 5 may branch now on a `spike/*` name (ADR-048 as amended), and merges after section 4.
