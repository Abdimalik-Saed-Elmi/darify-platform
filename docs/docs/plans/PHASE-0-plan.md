# Phase 0 — Draw the boundaries: plan

**Date:** 2026-11-06 · **Inputs:** build mandate §2.5 and §6, ADR-001 to ADR-015, `docs/conventions/*`, `docs/findings/EXISTING-DEFECTS.md`
**Rule:** this phase changes structure, not behaviour. Every step is **additive first** (copy the data, repoint the code, verify), and anything is removed only in a later, separate commit that can be reverted alone.

## Before any code (the gate)

1. The answers to `docs/questions/PHASE-0-questions.md` are back, and recorded as ADRs. Where a question is unanswered, this plan follows its stated default: a seventh `platform` area (Q0.4), mirror lists ignored by the architecture test (Q0.5), frozen API responses (Q0.3), and a JSON-only golden master (Q0.1). Any answer that differs from a default changes the steps below.
2. The spec PDFs are in `docs/spec/`, and ADR-009 has been checked against the plan.
3. The human has decided on security defects S1 to S4. Recommendation: hot-fix them on `main` *before* branching, so the baseline already includes the fixes.
4. The anonymisation procedure for the production snapshot is written and approved (ADR-013).
5. A disposable MongoDB replica set is available (Docker or a throwaway Atlas cluster).
6. Branch `phase-0/boundaries` is cut in `sukaan-api`, and in `sukaan-web` only if a step needs it. Nothing is committed to `main` during Phase 0.

## Steps (in order; each one is its own commit or commits, with up/down scripts and `--dry-run`)

| # | Step | Agent(s) | Done when |
|---|---|---|---|
| 1 | **Golden-master harness.** It dumps invoice generation, payment allocation, the owner statement and the trial balance as JSON: the data each screen and PDF is drawn from, because PDFs are rendered in the browser and stamped with a time (Q0.1). Nondeterministic numbers are masked. It runs on the demo seed in CI and on the anonymised snapshot as the gate. | backend, ledger | Two runs on unchanged code produce identical output |
| 2 | **Area manifest and architecture test.** Every Prisma model is assigned to `core`, `platform`, `pm`, `books`, `billing`, `utility`, `shop`, `stock` or `hr`. The test parses `schema.prisma` and the import graph. Known violations go on an allowlist that can only shrink (ADR-011). | schema, backend | The build fails on a deliberately introduced cross-area reference |
| 3 | **Property** is added. Each Building gets one Property (1:1), and `Unit.propertyId` is backfilled (ADR-006). | schema | Golden master unchanged |
| 4 | **Person** is added. It is backfilled from `Tenant` records and owner `User`s with no deduplication, the Company is added as an organisation Person, and `personId` is added beside existing references (ADR-003, ADR-007). | schema, backend | Golden master unchanged, with Person counts reconciled |
| 5 | **Ownership becomes core.** A share field is added (backfilled at 100%) and so is `personId`. Single-active behaviour is kept. A core service becomes the only writer (ADR-004). | schema, backend | Golden master unchanged |
| 6 | **Unit History** is added. Events are backfilled from Ownerships and Leases, and existing writers emit events through the core service (ADR-012). | schema, backend | Events reconcile with the source rows |
| 7 | **Management Mandate** is added. `UnitFeeSettings` moves under it, a partial unique index allows one active Mandate per Unit, and the backfill runs (ADR-007). | schema, backend, **ledger** | Golden master unchanged, and the index rejects a second active Mandate |
| 8 | **Rental fields move from `Unit` to the `pm` rental profile:** rents, the Management Charge rate and the occupancy caches. The data is copied first, then every reader and writer is repointed (ADR-005). | schema, backend, frontend, **ledger** | Golden master unchanged |
| 9 | **Document attachments are split.** Core links are kept, and `leaseId` moves to `pm` attachment rows (ADR-014). | schema, backend | Every document is still reachable from the same screens |
| 10 | **Role Assignments** generalise `StaffAssignment`. Existing MANAGER assignments are backfilled, and checks move into the service layer next to the route checks (ADR-015). | schema, backend | Manager access is unchanged, proved by a test per route group |
| 11 | **Module catalogue, Entitlement store and admin switches** (platform staff only). These are built on the existing plan and feature model. Every active Company gets a PM Entitlement dated from its creation. In Phase 0, switching PM off reuses the existing whole-Company read-only lock, and the full ADR-008 Wind-down service-layer enforcement comes in Phase 1 (Q0.12 default). | backend, frontend | Switch-off is tested on a fixture Company, and live Companies are unchanged |
| 12 | **Clean-up commits.** Old fields and columns that have been superseded are dropped, each in its own revertible commit. | schema | Golden master unchanged after every drop |
| 13 | **Collection rename** to `<area>_<snake_case_plural>` through the schema's name mapping, as one revertible commit. This step is cancelled if anything external reads collections by name (Q0.6). | schema | Golden master unchanged, and backups and scripts are updated |

Each step is checked by **reviewer** (who isn't told how the step was built). Steps 1, 7 and 8 also need **ledger**. A `cartographer` report already covers every area touched.

## What Phase 0 explicitly does *not* do

Fix the defects in `EXISTING-DEFECTS.md` (except any security hot-fixes the human approves, before branching), convert money to integer cents (Phase 1, ADR-010), rename "Owner Service Charge" in the UI (Phase 1, ADR-002), switch on joint-owner behaviour (ADR-004), or deduplicate Persons (ADR-003).

## Risks

- **The golden master isn't deterministic** because of random invoice numbers and receipt races. Step 1 masks them, and the harness must prove it is stable before step 2 starts.
- **The rental-field move in step 8 touches about 40 files.** It is the largest step. It is split per field group (rents, Management Charge rate, occupancy) so that each part can be reverted alone.
- **Scheduler state.** Jobs don't run automatically today (O1). Phase 0 must not switch them on by accident.
