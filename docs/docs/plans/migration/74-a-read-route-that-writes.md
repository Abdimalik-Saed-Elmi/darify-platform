# 74 — A read route that writes: `GET /units/:unitId/assignment` heals as it reads

**What was found:** `getUnitAssignment` (`UnitAssignmentController.ts:536`) calls
`reconcileOwnershipOccupancy` at `:552`, which reaches `ownership-occupancy.service.ts:68-76`
(`isDeleted:false, isActive:true`) → `syncUnitsOccupancy` → `unit-occupancy.service.ts:45
ensureRentalProfile` → `rental-profile.service.ts:199-205` `db.rentalProfile.create(...)`, and
only then reads the row back at `:639`. `unit-occupancy.service.ts:46-48` also rewrites
`Unit.status` through `writeRentalFields`. **A GET creates rows and mutates a column.**

**How it surfaced:** PR #56. `RentalProfile` was undeclared in the core-manager lane's model
set, so the lane copied it to neither side and every lane database began with zero
`pm_rental_profiles`. The route's own healing then created 42 of 48 profiles *during the
comparator run* — which is why only 2 units (G03, G04, the two with no Ownership row at all and
the only ones in a manager's scope) still answered `500/500`. **The heal is what disguised a
fixture omission as two broken units**, and because the comparator drives both engines, this GET
writes into both lane databases on every run.

**Why it matters beyond the lane:** Phase 2 writes against a schema where a read can already
mutate state. Read-time healing also hides missing backfills: the data looks present because
reading it creates it.

## What to build

- An inventory of every GET that reaches `reconcileOwnershipOccupancy` / `syncUnitOccupancy`
  (at least `UnitAssignmentController.ts:290`, `:462`, `:552`), each with what it can write.
- An owner decision, recorded: may a GET heal at all? If not, the heal moves to a backfill or an
  explicit write endpoint; if yes, it is declared and bounded.
- The ADR-005 / D2 backfill run so nothing depends on read-time healing for correctness.
- A regression guard: with the backfill applied, a read must write nothing (see ticket 75 — the
  existing guard cannot see writes into an undeclared model).

**Blocked by:** none. Should land before Phase 2 writes touch units, ownerships or occupancy.

## Acceptance criteria

- [ ] The inventory committed, each site naming the rows and columns it can write
- [ ] The owner's decision recorded with its reasoning
- [ ] Backfill run and verified, so no read is load-bearing for profile existence
- [ ] A read-writes-nothing proof on an affected lane, red before the fix and green after
