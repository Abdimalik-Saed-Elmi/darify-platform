# The last unexplained route: `GET /api/v1/manager/units/:unitId/assignment`

3 December 2026. Measured from PR #48's committed core-manager pass-d reports, the fixture source
(read only) and the lane databases three earlier core-manager runs left behind.

## The question

Main measures COVERED 442 of 452. Nine of the ten uncovered routes ride named fix tickets. This one
rode nothing: PR #48's core-manager lane answered it **200/200 on 40 of 42 requests and 500/500 on
2**, so the comparator PASSES on it (both engines fail identically, 0 differences) while the gate's
`routeWorst >= 500` rule in `scripts/coverage-across-refs.mjs` keeps it out of COVERED.

## The two failing requests

Both are the same actor and the same shape — `GET`, no query, no body, role `MANAGER`, login
`sahra.manager@hamarhomes.test`, inside the one Building her `StaffAssignment` gives her:

| unit | MongoDB URL | PostgreSQL URL | status | comparator differences |
| --- | --- | --- | --- | --- |
| G03 | `/api/v1/manager/units/6afd5938cb73743928a01ea0/assignment` | `/api/v1/manager/units/cgne0bj72xc1yxlexwco1aee2/assignment` | 500 / 500 | 0 |
| G04 | `/api/v1/manager/units/6afd5938cb73743928a01ea2/assignment` | `/api/v1/manager/units/cv1t1h4aanlapliiinhjkb0r1/assignment` | 500 / 500 | 0 |

Identical in both comparator passes. `the-two-failing-requests.json` holds this read back out of the
reports themselves.

## The error, from both harness logs

```
RentalProfileMissingError: No RentalProfile for Unit(s) <unitId>: the Phase 0 step 9 backfill has not run for them
    at rentalValuesFor   (apps/api/src/areas/pm/rental-profile/rental-profile.service.ts:142)
    at readRentalProfile (apps/api/src/areas/pm/rental-profile/rental-profile.service.ts:147)
    at getUnitAssignment (apps/api/src/controller/admin/owner/UnitAssignmentController.ts:626)
```

Same class, same message, same frames on both engines. `getUnitAssignment` reads the profile
unconditionally once the Unit is found (`:639` on main, `:626` at the run's commit `347a11d6`), and
`rentalValuesFor` fails closed (D1) when the Unit has none.

## The cause: `RentalProfile` is not in this lane's declared model set

`scripts/m2/model-set-core-manager.json` at `origin/main` (6d314959) lists 29 models and
**`RentalProfile` is not one of them**, nor is it in `m2CoreManager.fixtureModels` in
`scripts/ab-comparator/lanes.ts`. `migrate-core-manager.mjs` copies only the declared models, to
both sides, so **every core-manager lane database starts with zero `pm_rental_profiles` rows** — the
model appears nowhere in pass-d's own measurement (`migrate/05-measure2.txt`, 29 tables).

Eight other lanes already declare it: financial-manager, financial-admin, accounting, admin-reports,
core-admin, global-platform, reports-manager, tenancy-people. Their reports carry
`"RentalProfile": 48`.

The lane's closure check could not catch the omission. It refuses to run when a **required foreign
key** leaves the set, and `RentalProfile.unitId` is an opaque `String` with no `@relation` on the
MongoDB side — the exact shape of M1c's `building.company_id` finding.

### Why only two of 48 Units, not all 42 requests — the route heals itself on a GET

Starting from zero profiles, 40 of 42 requests should have failed too. They did not, because
**`getUnitAssignment` creates the row it is about to read**. It does two things, in this order:

```
UnitAssignmentController.ts:552   await reconcileOwnershipOccupancy({ companyId, unitIds: [unitId] })
UnitAssignmentController.ts:639   const rental = await readRentalProfile(prisma, fullUnit.id)
```

`reconcileOwnershipOccupancy` (`services/ownership-occupancy.service.ts:59`) selects Ownership rows
with `isDeleted: false` **and** `isActive: true`, then `syncUnitsOccupancy` → `syncUnitOccupancy` →
`ensureRentalProfile`, which **creates** the profile from the Unit's ADR-018 mirror columns. So the
route heals its own missing row at `:552` and reads it back at `:639`. A Unit with **no active
Ownership** is synced by nothing, so `:639` finds no profile and fails closed.

The correlation is exact across all 48 Units (`why-only-two-units.txt`): `active_ownership_rows = 0`
if and only if the Unit has no profile. G03 and G04 have no Ownership row at all; Suite
201/202/301/302 have one each but inactive. Only G03 and G04 sit inside a manager's scope, so
exactly 2 of the lane's 42 assignment requests 500.

This also explains the lane databases: every full core-manager run ends with exactly **42 profiles,
all with `legacy_id` NULL and cuid ids, created inside a ~20 second window** — written by the app
while the comparator drove it, never by the migration, which upserts *on* `legacy_id` and would have
set it. Reproduced in three independent lane databases
(`lane-profiles-are-written-by-the-app.txt`).

Two things worth the owner's attention, neither of them this ticket's to fix:

- **A read route writes.** `GET .../assignment` creates `pm_rental_profiles` rows, and
  `syncUnitOccupancy` will also rewrite `Unit.status` when the cached value disagrees with the
  derived occupancy. That is pre-existing product behaviour (the ADR-018 / ledger-review S7 self-heal),
  identical on both engines, not a migration question.
- **No gate was watching.** `reads-wrote-nothing-port66.mjs` checks only the collections of
  `P66_MONGO_MODELS` — this lane's model set — so writes into the undeclared `pm_rental_profiles`
  were invisible to it. It is not a step of `retake-core-manager.sh` in any case. An undeclared
  model is not just uncopied; it is also unwatched.

## The classification: FIXTURE GAP, not faithful behaviour

The fixture source `sukaan_b23_test` holds **48 Units and 48 `pm_rental_profiles` — one for every
Unit, G03 and G04 included** (`source-rental-profile-coverage.json`, read only, nothing written):

| unit | unitId | source profile | monthlyRent | annualRent | status |
| --- | --- | --- | --- | --- | --- |
| G03 | `6afd5938cb73743928a01ea0` | `6afd5938cb73743928a01ea1` | 550 | 6600 | OCCUPIED |
| G04 | `6afd5938cb73743928a01ea2` | `6afd5938cb73743928a01ea3` | 550 | 6600 | OCCUPIED |

So MongoDB does **not** 500 for this input today: the row the handler needs is there. The 500 is an
artifact of the lane copy, not of the application — a FIXTURE GAP, and no owner ruling is owed. It is
not a migration defect either: PostgreSQL fails for precisely the reason MongoDB fails, from the
same missing row, and `docs/docs/findings/BROKEN-81-CAUSES.md` is not touched.

Nothing about G03 and G04 is empty or malformed. They carry `monthly_rent` 550 and `annual_rent` 6600
on their ADR-018 mirror columns — the very values their source profile holds. The four Suite units
that also lack a profile do have all-NULL rents, but they are outside every manager's scope and were
never asked about.

## The fix

Declare the model the route reads:

- `apps/api/scripts/m2/model-set-core-manager.json` — `RentalProfile` after `RentalUnit` (load order:
  `Company` and `Unit` both precede it), with `RentalProfile.companyId -> Company` and
  `RentalProfile.unitId -> Unit` in `opaqueIdColumns`, on the set's own precedent. All six of its
  `Float` columns already carry a `MONEY` verdict in `docs/scripts/money-verdicts/verdicts.json`, so
  the migration's Float stop is satisfied without a new declaration.
- `apps/api/scripts/ab-comparator/lanes.ts` — `RentalProfile` in `m2CoreManager.fixtureModels` and
  `RentalProfile: "pm_rental_profiles"` in `mongoCollections`, so the comparator's starting point
  proves the 48 profiles land equal on both sides rather than leaving it to be believed.

See `retake/` for the two from-nothing re-runs that measure the result, and `gate/` for the coverage
gate's three runs.

## What it was worth, and a correction

`node scripts/coverage-across-refs.mjs`, three runs, each with its own exit code (`gate/`):

| run | ref set | ANSWERING IDENTICALLY | held | **COVERED** | exit |
| --- | --- | --- | --- | --- | --- |
| A | all refs at `6d314959`, before PR #54 merged | 442 | 9 | **442** | 0 |
| B | `origin/main` today (`a519788a`), this branch set aside | 442 | 10 | **441** | 0 |
| C | the same ref set plus this branch | 443 | 10 | **442** | 0 |

**Main measures COVERED 441 today, not 442.** 442 was true at run A, before PR #54 merged; PR #54
added the tenth hold (`/api/v1/admin/financial/invoices`, ticket 72), and a hold is subtracted, so
main fell to 441 — the same 441 PR #54's merge commit measured on its own branch.

This change is worth **+1**: ANSWERING IDENTICALLY 442 → 443, COVERED 441 → 442. The route is in
neither hold list nor the ruled list, so the +1 is earned by serving. Run B is what attributes it to
this branch rather than to PR #54's merge — A and C alone read 442 → 442 and would have hidden both
moves at once.
