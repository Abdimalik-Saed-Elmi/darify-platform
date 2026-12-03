# Ticket 69's plant: what it carries, and why each piece had to be measured first

`apps/api/scripts/m2/plant-building-less-unit.mjs`, ticket 68's script, with ONE OPT-IN ARM added
(`T69_PLANT_OWNERSHIP=1`). Off, it is byte-for-byte ticket 68's plant - that ticket's own lane must
keep planting exactly what it planted. On, it plants three rows instead of two and narrows the
clone source. Every claim below is asserted by the script itself on every run, or measured in a
committed control; nothing is believed.

| Piece | Why it is there | The measurement that put it there |
|---|---|---|
| A Unit with `buildingId` REMOVED (missing, not null) | No lane fixture has ever held one, so the four `orderBy: { building: { name } }` sites were never exercised. THE PLANT IS THE POINT. | ticket 68, `M2-missing-relation-sorts-1202` |
| Its RentalProfile | Phase 0 step 9: a Unit without one 500s (`RentalProfileMissingError`) on whichever arm pages it into view, and two arms 500ing identically "agree" without exercising the sort. | ticket 68's first control, `M2-missing-relation-sorts-1202/control-missing-rentalprofile` |
| **An Ownership on the planted Unit** (ticket 69) | `owners/:ownerId/units` reads Units THROUGH Ownership (`OwnerProfileController.listOwnerUnits`), so ticket 68's two-row plant could not put a building-less row on that route AT ALL - the hold's own route would have passed without ever touching the defect. | ticket 69's contract, from PR #52's review |
| **The clone source must be a SOLE-HOLDER, LEASE-LESS Unit** (ticket 69) | The planted Unit has no Lease of its own, so the three occupancy caches it clones - `Unit.status` (the ADR-018 mirror), `RentalProfile.status` and `Ownership.occupancyType` (ADR-005) - must already hold the values a lease-less Unit derives, or the first read HEALS them and stamps each engine's own wall clock. A sole holder is also required because a joint set's member carries an `ownerShare` that does not sum to 10000 alone (ADR-042). | **`control-cache-heal/` in this directory** - the first cut cloned Unit 101, which has an active lease |

## The control that made the clone-source rule (`control-cache-heal/`)

The first cut of the ticket-69 plant cloned the copy's first Unit by `_id` - Unit 101, which has an
active Lease, so `status = OCCUPIED` and the cloned Ownership's `occupancyType = RENTAL`. The
planted Unit has no Lease, so the derived occupancy is VACANT, and the two cache writers -
`unit-occupancy.service.ts:46` and `areas/core/ownership.service.ts:99`, each of which writes ONLY
when the cache differs from the derived value - healed both caches on the FIRST read of
`GET /api/v1/admin/units/:unitId/assignment`. One write per side, each stamped by its own engine's
clock, 117 ms apart:

```
GET /api/v1/admin/units/:unitId/assignment | assignment of unit T68-NO-BUILDING | /data/assignment/updatedAt
    left  2026-12-03T12:19:26.923Z   right 2026-12-03T12:19:26.806Z
GET /api/v1/admin/units/:unitId/ownerships | ownerships of unit T68-NO-BUILDING | /data/0/updatedAt
    left  2026-12-03T12:19:26.923Z   right 2026-12-03T12:19:26.806Z
```

Comparator FAIL, exit 1, 2 undeclared differences (report verdict and exit code agreeing), both on
the planted rows. The fixture's own 48 Units show no such difference, which is the proof that the
heal - not the loader - wrote those timestamps: `scripts/m2/declared-drift-core-admin.json`'s
reads-that-write drift is row counts, and an UPDATE of an existing row never appears in it.

Rather than declare two wall-clock differences as expected breakage, the plant was narrowed: the
clone source must be a Unit held by exactly one active Ownership, with NO active Lease, carrying
exactly one RentalProfile. The copy holds 11 such Units; the first by `_id` is Unit **304**
(`status AVAILABLE`, `occupancyType VACANT`, `ownerShare 10000`). With that source the caches are
already right, nothing heals, and the two classes vanish - the re-recorded declaration set adds
NOTHING to main's (0 classes added, 0 retired).

This control is kept because it is the only thing that proves the rule is measured rather than
guessed, and because the same heal will bite the next ticket that plants a Unit.
