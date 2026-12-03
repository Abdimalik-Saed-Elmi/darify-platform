# Ticket 73: the last unexplained route was a fixture gap, not a bug to rule on

`GET /api/v1/manager/units/:unitId/assignment` was the one route on main that was neither COVERED nor
riding a named fix ticket. It is now diagnosed, fixed and re-measured from nothing twice.

## What the 500s were

PR #48's core-manager pass-d answered the route **200/200 on 40 of 42 requests and 500/500 on 2**.
The two are the same actor and the same shape — `GET`, no query, no body, role `MANAGER`, login
`sahra.manager@hamarhomes.test`:

| unit | MongoDB URL | PostgreSQL URL | status |
| --- | --- | --- | --- |
| G03 | `/api/v1/manager/units/6afd5938cb73743928a01ea0/assignment` | `/api/v1/manager/units/cgne0bj72xc1yxlexwco1aee2/assignment` | 500 / 500 |
| G04 | `/api/v1/manager/units/6afd5938cb73743928a01ea2/assignment` | `/api/v1/manager/units/cv1t1h4aanlapliiinhjkb0r1/assignment` | 500 / 500 |

Both engines raise the same thing, so the comparator records 0 differences and PASSES, while the
gate's `routeWorst >= 500` rule keeps the route out of COVERED:

```
RentalProfileMissingError: No RentalProfile for Unit(s) <unitId>: the Phase 0 step 9 backfill has not run for them
    at rentalValuesFor   (apps/api/src/areas/pm/rental-profile/rental-profile.service.ts:142)
    at readRentalProfile (apps/api/src/areas/pm/rental-profile/rental-profile.service.ts:147)
    at getUnitAssignment (apps/api/src/controller/admin/owner/UnitAssignmentController.ts:626)
```

## The cause

`RentalProfile` was **not in this lane's declared model set**, so `migrate-core-manager.mjs` copied it
to neither side and every core-manager lane database started with zero `pm_rental_profiles` rows.
Eight other lanes already declared it. The lane's closure check could not catch the omission: it
refuses to run when a *required* foreign key leaves the set, and `RentalProfile.unitId` is an opaque
`String` with no `@relation` — the shape of M1c's `building.company_id` finding.

## Falsifying the brief's first hypothesis

The brief's leading candidate was a pre-existing production bug faithfully reproduced, which would
have needed an owner ruling. **It is not.** The fixture source `sukaan_b23_test` holds **48 Units and
48 `pm_rental_profiles` — one per Unit, G03 and G04 included**, each carrying `monthlyRent` 550 and
`annualRent` 6600 (read only, nothing written). MongoDB does not 500 for this input today; the row
the handler needs is there. So this is a **FIXTURE GAP**, no ruling is owed,
`scripts/owner-ruled-differences.json` is untouched, and `BROKEN-81-CAUSES.md` is not touched either
— PostgreSQL failed for precisely the reason MongoDB failed.

## Why only 2 of 48 Units, not all 42 requests — the route writes on a GET

Starting from zero profiles, every request should have failed. They did not, because
**`getUnitAssignment` creates the row it is about to read**:

```
UnitAssignmentController.ts:552   await reconcileOwnershipOccupancy({ companyId, unitIds: [unitId] })
UnitAssignmentController.ts:639   const rental = await readRentalProfile(prisma, fullUnit.id)
```

`reconcileOwnershipOccupancy` syncs only Units with an Ownership that is `isActive` and not
`isDeleted`, and that sync reaches `ensureRentalProfile`, which **creates** the profile from the
Unit's ADR-018 mirror columns. A Unit with no active Ownership is synced by nothing, so `:639` fails
closed. The correlation is exact over all 48 Units: `active_ownership_rows = 0` if and only if the
Unit has no profile. G03 and G04 have no Ownership row at all; Suite 201/202/301/302 have one each
but inactive; only G03 and G04 are in a manager's scope.

This is confirmed in the lane databases themselves: three independent core-manager runs each end with
exactly **42 profiles, all `legacy_id` NULL, cuid ids, created inside a ~20 second window** — written
by the app under the comparator, never by the migration, which upserts *on* `legacy_id`.

Two things for the owner, neither this ticket's to fix:

- **A read route writes.** `GET .../assignment` creates profile rows, and `syncUnitOccupancy` will
  also rewrite `Unit.status` when the cache disagrees with the derived occupancy. Pre-existing
  product behaviour (ADR-018 / ledger review S7), identical on both engines.
- **No gate was watching.** `reads-wrote-nothing-port66.mjs` checks only the collections of
  `P66_MONGO_MODELS`, this lane's model set, so writes into the undeclared `pm_rental_profiles` were
  invisible — and it is not a step of `retake-core-manager.sh` anyway. An undeclared model is not just
  uncopied, it is unwatched.

## The change

- `apps/api/scripts/m2/model-set-core-manager.json` — `RentalProfile` after `RentalUnit`, with
  `RentalProfile.companyId -> Company` and `RentalProfile.unitId -> Unit` in `opaqueIdColumns`, on the
  set's own precedent, and the `note` recording why it was always inside the closure. All six of its
  `Float` columns already carry a `MONEY` verdict, so the migration's Float stop needed nothing new.
- `apps/api/scripts/ab-comparator/lanes.ts` — `RentalProfile` in `m2CoreManager.fixtureModels` and
  `RentalProfile: "pm_rental_profiles"` in `mongoCollections`, so the comparator's starting point
  proves the 48 profiles land equal on both sides rather than leaving it to be believed.

## Evidence

Committed under `docs/docs/findings/M2-manager-assignment-1203/`:

- `README.md` — the whole diagnosis
- `the-two-failing-requests.json` — the 2 requests read back out of PR #48's own comparator reports
- `source-rental-profile-coverage.json` — 48 Units, 48 profiles in the read-only source
- `why-only-two-units.txt` — the active-Ownership correlation over all 48 Units
- `lane-profiles-are-written-by-the-app.txt` — 42 profiles, `legacy_id` NULL, in three lane databases
- `prove-load-order.txt` — 30 models, 92 edges, exit 0
- `HOW-THIS-WAS-RUN.sh` and `retake/run1`, `retake/run2` — the two from-nothing re-runs
- `cleanup-proof.txt` — dbpaths deleted, both `asg_` databases dropped, 0 remaining
- `gate/` — the coverage gate, three runs with their exit codes

## The gate: three runs, and a correction to the brief

| run | ref set | ANSWERING IDENTICALLY | held | **COVERED** | exit |
| --- | --- | --- | --- | --- | --- |
| A | all refs at `6d314959`, before PR #54 merged | 442 | 9 | **442** | 0 |
| B | `origin/main` today (`a519788a`), this branch set aside | 442 | 10 | **441** | 0 |
| C | the same ref set plus this branch | 443 | 10 | **442** | 0 |

**Main measures COVERED 441 today, not 442.** The 442 figure was true before PR #54 merged. PR #54
added the tenth hold (`/api/v1/admin/financial/invoices`, ticket 72) and a hold is subtracted, so
main fell 442 → 441 — exactly the 441 PR #54's own merge commit measured on its branch.

**This branch is worth +1 and it is this route:** ANSWERING IDENTICALLY 442 → 443, COVERED
441 → **442**. The route is in neither hold list nor the ruled list, so the +1 is earned by serving,
with nothing subtracted and no ruling counted on its behalf. Run B is what attributes the +1 to this
branch rather than to PR #54's merge; A and C alone would have read 442 → 442 and hidden both moves.

## Resource cleanup

Both mongod dbpaths deleted; `asg_core_manager_pg_r1` and `_r2` dropped, read back as 0 remaining
(`cleanup-proof.txt`). One honest note: the `sukaan-pg` container was found `Exited(255)` with the
Docker daemon down when cleanup was first attempted — the previous session's process exit took the
daemon with it. Docker Desktop and the container were restarted, PostgreSQL ran a full
data-directory fsync recovery (~7 minutes), and the drop then completed. No evidence was at risk:
the lane reports were already committed.

## Routes compared (phrased so ruling J can bind these numbers)

Gate J (`scripts/check-route-claims-have-reports.mjs`) only recognises a count next to the word
compared, so the figures below are restated in that form. PR #56 review, note 2: the table further
down writes them as bare cells, which left the claims gate green because it could not see them.

- main alone, this branch set aside: **442 routes compared** identically, 10 held, COVERED 441.
- with this branch: **443 routes compared** identically, 10 held, COVERED 442.
- this lane re-run: 42 REQUESTS on the assignment route, 42 of 42 at [200,200], zero 5xx (requests, not routes - the phrase routes-compared is deliberately not used here, because it would be a false route count).

Reports backing them: `docs/docs/findings/M2-manager-assignment-1203/retake/run1/compare1/comparator-report.json`
and its run2/compare2 siblings.

