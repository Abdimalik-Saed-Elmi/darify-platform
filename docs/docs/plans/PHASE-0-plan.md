# Phase 0 — Draw the boundaries: plan (revision 3)

**Revision 3 (2026-11-06)** records the round 2 answers (ADR-036 to ADR-047) in the gate table and in steps 2, 6, 7, 8, 9, 11 and 12. No step was added or reordered.

**Date:** 2026-11-06 · **Revision 2** folds in `docs/questions/PHASE-0-answers-round-1.md` (ADR-016 to ADR-033) and the nine changes and defect triage in `docs/plans/PHASE-0-plan-review.md` (ADR-034).
**Inputs:** build mandate §2.5 and §6, ADR-001 to ADR-034, `docs/conventions/*`, `docs/findings/EXISTING-DEFECTS.md`
**Rule:** this phase changes structure, not behaviour. Every step is **additive first**: copy the data, repoint the code, verify. Anything is removed only in a later, separate commit that can be reverted on its own. Every existing API response is frozen (ADR-018).

## Before any code (the gate)

| # | Gate item | State |
|---|---|---|
| 1 | The round 1 answers are recorded as ADRs, and ADR-003, ADR-007 and ADR-013 are amended | ✔ done (ADR-016 to ADR-034) |
| 2 | The five specification PDFs are in `docs/spec/`, and ADR-009 has been checked against the plan PDF | ✔ done: the PDFs are in place, and the check passes (`docs/findings/SPEC-RECONCILIATION.md`) |
| 3 | **Tier 1** security fixes (S1, S2, S4, S6) are hot-fixed on `main`, deployed, and **have run in production for three working days** (ADR-017, ADR-034). **S6 is held** and ships with the baseline cutover. Tier 1 ships **on the live code `aebf690`** and counts as live only once observed from outside (ADR-036) | Branches ready on `aebf690`; the deploy waits for Q1 |
| 4 | A decision on **Tier 2** (M1, M2, M3, M9, plus swallowed posting failures raising an alarm): do it before the baseline, or record why not (ADR-034) | ✔ **Tier 2 accepted.** It lands in the separate baseline cutover, after a data-remediation operation (ADR-037, `docs/plans/BASELINE-CUTOVER-plan.md`) |
| 5 | The **mask register** (`docs/plans/PHASE-0-mask-register.md`) is written and reviewed by the human before the first baseline. It holds at most ten fields (ADR-016) | ✔ reviewed and approved: R1–R4 (ADR-040) |
| 6 | The anonymisation procedure for the production snapshot is written and approved (ADR-013) | Defaults approved (ADR-039). **One snapshot for the whole of Phase 0**, taken after the cutover bake. Waits for Q4 (access) and Q5 (law and contracts) |
| 7 | A disposable MongoDB replica set is available (Docker or a throwaway Atlas cluster) | Not started |
| 8 | Branch `phase-0/boundaries` is cut in `sukaan-api` (and in `sukaan-web` only for step 12) **after** item 3. Nothing is committed to `main` during Phase 0 except logged emergency fixes (ADR-017). **Until the branch is cut, work goes ahead on `spike/*` branches under the four conditions of ADR-048** | Not cut. Spike work under ADR-048 |
| 9 | **Release blocker for the sales module (round 6 R6-H-6, Brief 9 AC):** the sales module is not usable with real data until title evidence is private with signed URLs. Closed by `spike/b9-ac-private-acl` (`73a37f6`) once it is integrated, SA's deal papers go private, the production bucket is confirmed (ADR-047(b)), and the ACL-change script's production dry run shows nothing public or the human approves `--apply` | **Open.** Built on a spike; not integrated; nothing real uploaded |

**Step 1 is split (ADR-035).** **Step 1a** builds the harness, proves it on the demo seed, drafts the mask register and writes the pinning tests. It is *not* gated, and it runs on a spike branch. **Step 1b** captures the baseline on the anonymised production snapshot, and it waits for gate items 3 to 7: Tier 1 has been deployed and running for three working days, Tier 2 has landed and baked if it is approved, the mask register has been reviewed, and the anonymisation procedure has been approved.

## Steps

The order follows ADR-033: harness → new collections → **architecture test** → backfills → repointing → field drops → console. Each step is its own commit or commits, with up and down scripts and `--dry-run`. **Every backfill includes soft-deleted rows and carries their deleted flag across**, and reports its counts separately for live and deleted rows (ADR-030).

| # | Step | Agent(s) | Done when |
|---|---|---|---|
| 1 | **Golden-master harness, mask register and known-bugs file.** The harness dumps the JSON each screen and PDF is drawn from, for invoice generation, payment allocation, the owner statement and the trial balance. It doesn't compare PDF bytes (ADR-016). Every masked field is listed in `docs/plans/PHASE-0-mask-register.md` with a one-line reason, and the list is capped at ten. Each reproduced defect is listed in `docs/known-bugs-phase0.md` with the test that pins it. The harness runs on the demo seed in CI and on the anonymised snapshot at the rehearsal. | backend, ledger | Two runs on unchanged code give identical output, and the human has reviewed the register |
| 2 | **Area register and architecture test.** Every Prisma model and its collection is assigned to `core`, `platform`, `pm`, `books`, `billing`, `utility`, `shop`, `stock` or `hr` (ADR-019), and the empty areas `assoc` and `sales` exist with their rules. The rules are revision 2 (ADR-041): Role Assignment and the Entitlement store are reserved for `platform`; Modules, utility and shop may read stock and hr; the mirror snapshot covers platform and books too. The audit log's record references are opaque, the unit-type catalogue is in core without its rate, and maintenance and expenses are in `pm` and marked *provisional*. The test parses `schema.prisma` and the import graph. It ignores mirror lists, but **the current core-side mirror set is a snapshot fixture, and a new mirror fails the build** (ADR-020). Known violations go on an allowlist that can only shrink (ADR-011). | schema, backend | The build fails on a deliberately added cross-area reference, and on a deliberately added core mirror |
| 3 | **Property, and the Unit's Building becomes optional.** Each Building gets one Property (1:1), and `Unit.propertyId` is backfilled (ADR-006). `Unit.buildingId` becomes optional in the schema, and no data or code path changes (ADR-028). | schema | The golden master is unchanged, and no Unit has a null Building |
| 4 | **Address becomes a core record.** Building and Unit address fields are copied into Address records (one shared record where a Building and its Units hold the same address), and readers are repointed behind the frozen responses (ADR-029). The old fields are dropped in step 13. | schema, backend | The golden master is unchanged, and every old address field equals its Address |
| 5 | **Person.** Persons are backfilled from `Tenant` records and owner `User`s, one Company each (ADR-022), and the Company is added as an organisation Person. `personId` is added beside the existing references (ADR-003). The four amendments in ADR-024 apply. **(a)** A system-created owner-occupier profile is linked to its Owner's Person only when all four conditions hold, and otherwise the pair is logged as a candidate. **(b)** Nothing is linked on a placeholder email. **(c)** A placeholder email isn't copied into `Person.email` (conditional on answers file §4.2). **(d)** A login with several tenant profiles is left unlinked and logged. Identity fields are copied to Person and readers and writers are repointed (ADR-026). `User.email` and `Person.email` are never synced. | schema, backend | The golden master is unchanged, Person counts reconcile, and the candidate log and the unlinked-login log are produced |
| 6 | **Ownership becomes core.** The **`ownerShare`** field (Owner's Share, ADR-042) is added and backfilled at 100%, and `personId` is added. Only one Ownership stays active at a time, as now. A core service becomes the only writer (ADR-004). | schema, backend | The golden master is unchanged |
| 7 | **Unit History.** Unit Events are backfilled from Ownerships and Leases, writing **the minimum set that rebuilds the existing Unit History screen exactly, and no more** (ADR-032). Existing writers emit events through the core service (ADR-012). Unit Event carries an optional **`authorisedByPersonId`**, null in the backfill (ADR-044). | schema, backend | The existing screen's data, rebuilt from events, matches today's, and each event type written is needed for that match |
| 8 | **Management Mandate.** Every Unit that hasn't been deleted gets an open Mandate, ignoring head office (ADR-023). `UnitFeeSettings` moves under it, and a partial unique index allows only one active Mandate per Unit. Each Mandate gets an **`origin`** of `recorded`, `backfill`, or **`backfill_assumed`** where the Company is Representative Owner only because no Owner was recorded. **A change of Owner closes the Mandate and opens a new one.** The backfill creates one closed Mandate per past ownership period, carrying **`fees_are_assumed: true`**, which defaults to false (ADR-025). Every Mandate carries **`periodApportionment`** (`whole_period` | `pro_rata`), backfilled as `whole_period` (ADR-046). Soft-deleted fee settings are recorded as history with `fees_are_assumed=false` and charge nothing (ADR-040 H6). | schema, backend, **ledger** | The golden master is unchanged, the index rejects a second active Mandate, and `origin` and `fees_are_assumed` counts are reported |
| 9 | **Rental fields move from `Unit` to the `pm` rental profile:** rents, the Management Charge rate and the occupancy caches (ADR-005). The data is copied first, then every reader and writer is repointed. The old response shape is rebuilt in **one named compatibility shim** that points at ADR-018. **No frontend change:** if one turns out to be needed, the freeze isn't holding, and that is found before going on. The step is split by field group. **Every cached count is checked against its real count before and after the move**, and disagreements are reported, not corrected (ADR-040 H10; known-bugs row 16). | schema, backend, **ledger** | The golden master is unchanged, `sukaan-web` has no diff, and the cached-count report is the same before and after |
| 10 | **Document attachments are split.** Core links are kept, and `leaseId` moves to `pm` attachment rows (ADR-014). | schema, backend | Every document is still reachable from the same screens |
| 11 | **Role Assignments** generalise `StaffAssignment`, as a **platform** model (ADR-041 (a)). Existing MANAGER assignments are backfilled, and Company admins keep access through their login type (ADR-031). Checks are added in the service layer next to the route checks. **Manager access stays exactly as it is today, including the S3 gaps**, which are fixed in Phase 1 (ADR-034). | schema, backend | Manager access is unchanged, proved by a test per route group |
| 12 | **Module catalogue, Entitlement store and admin switches**, held by **platform staff only, by design** (ADR-027). The Entitlement store is a **platform** model; the plan catalogue stays in billing, and the plan-limit check becomes a platform port (ADR-041 (b)). Each Entitlement has a `source`, one of six statuses (Phase 0 writes only `active` and `read_only`), a derived current-use state, and an append-only `EntitlementChange` log (ADR-043). Every active Company gets a PM Entitlement dated from its creation. Switching PM off reuses the existing whole-Company read-only lock, and the full ADR-008 Wind-down comes in Phase 1. | backend, frontend | Switch-off is tested on a fixture Company, live Companies are unchanged, and a Company admin can't flip a switch |
| 13 | **Clean-up commits.** Superseded fields are dropped: the old address, rental and identity fields and the moved document link, each in its own revertible commit. | schema | The golden master is unchanged after every drop |

Each step is checked by **reviewer**, who isn't told how it was built. Steps 1, 8 and 9 also need **ledger**. A `cartographer` report already covers every area touched.

**Emergency fixes after the baseline** are merged straight into `phase-0/boundaries`, with the baseline recaptured before and after each one. Each is logged in `docs/plans/PHASE-0-emergency-log.md` (ADR-017). Phase 0 reaches production as **one cutover** after the rehearsal.

## Moved out of Phase 0

- **The collection rename** (the old step 13) is now the first commit of Phase 1, and only if the human confirms nothing outside the repo reads collection names, the four maintenance scripts change in the same commit, and a restore-from-backup rehearsal passes (ADR-021). Until then, collection areas live in the step 2 register and only new collections are prefixed.
- **S3 manager scope:** Phase 1, done alongside the service-layer role checks, with the client told (ADR-034).

## What Phase 0 explicitly does *not* do

It doesn't:
- fix the defects in `EXISTING-DEFECTS.md` (except the Tier 1 fixes, and Tier 2 if approved, both before branching);
- convert money to integer cents (Phase 1, ADR-010);
- rename "Owner Service Charge" in the UI (Phase 1, ADR-002);
- switch on joint-owner behaviour (ADR-004);
- deduplicate Persons beyond the four-condition owner-occupier link (ADR-003, ADR-024);
- give Company admins Role Assignments (ADR-031);
- change any existing API response (ADR-018).

## Risks

- **The golden master isn't deterministic** because of random invoice numbers and receipt races. Step 1 masks them, and those masks count against the ten-field cap. Tier 2 (M2, M3) would remove both masks. The harness must prove it is stable before step 2 starts.
- **The rental-field move in step 9 touches about 40 backend files.** It is the largest step, and it is split by field group (rents, Management Charge rate, occupancy) so that each part can be reverted alone. The frontend's zero diff is its tripwire.
- **The scheduler is off** (O1). Jobs don't run automatically today, and Phase 0 must not switch them on by accident.
- **The architecture test is the only enforcement** on MongoDB (ADR-001, ADR-020). If step 2 is weak, every later step is unguarded.
