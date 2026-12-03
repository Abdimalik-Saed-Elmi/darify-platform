# M2 ticket 69: the planted re-runs (3 December 2026)

Ticket: `docs/docs/plans/migration/69-planted-rerun-releases-the-last-four-holds.md`. PR #52
(ticket 68) landed the missing-relation sort fix and released 2 of its 6 holds; this ticket owns the
other four, each released only by ITS OWN lane's from-nothing re-run with a planted building-less
Unit. **Two of the four are released here, one is proved at route level but its lane cannot pass,
and the fourth is released on the manager-scope ruling PR #52 established.** The accounting is in
section 5; it is not four greens.

Resources (no other lane's): mongod 27421-27425 on dbpaths under `C:/dev/t69-dbs`, each deleted once
its evidence was committed; PostgreSQL `t69_*` in the `sukaan-pg` container, dropped at the end with
the proof under `cleanup/`; harness 4871-4878. The shared fixture `sukaan_b23_test` on
127.0.0.1:27017 was only ever READ - the plant writes a LANE-LOCAL copy and cannot name the fixture.
Every command that ran is in `how/` (the three drivers, verbatim, plus `how/COMMANDS.txt`).

## 1. The plant

`PLANT.md` in this directory: what the three planted rows are, and the control that measured why the
clone source must be a sole-holder, lease-less Unit. In one line: ticket 68's plant plus **an
Ownership on the planted Unit** (without it, `owners/:ownerId/units` - which reads Units THROUGH
Ownership - never returns a building-less row and a PASS there proves nothing), behind the opt-in
`T69_PLANT_OWNERSHIP=1`, with the planted `_id`s fixed so two from-nothing builds are comparable by
exit code rather than by argument.

## 2. The builds, each with its own exit code

| Lane | Build | Verdict |
|---|---|---|
| m2-core-admin | `control-cache-heal/` (the first plant cut: a LEASED clone source) | driver exit 1; comparator **FAIL exit 1**, report verdict FAIL - 2 undeclared `updatedAt` differences, both on the planted rows, 34 declared classes moved |
| m2-core-admin | `record/` (the re-record cycle's recording run) | driver exit **2 by design** - a recording run is not a verdict |
| m2-core-admin | `fresh-objectid-pair/run1`, `run2` (PASS pair, FRESH ObjectIds) | both **retake exit 0, comparator PASS exit 0**, drift exactly the declared drift; `compare-two-reports.mjs` **exit 1 on `perRequest` alone** - the plant's own random `_id` is in the per-Unit URLs. This is the measurement that made the planted ids fixed. |
| m2-core-admin | `run1/`, `run2/` (the PASS pair, FIXED planted ids) | see section 3 |
| m2-core-manager | `run1/`, `run2/` | see section 3 |
| m2-admin-reports | `run1/` | driver exit 1; comparator **FAIL exit 1** - **20 undeclared differences, all of them on `GET /api/v1/admin/reports/occupancy`**, a SECOND DEFECT the plant exposed (section 4). The held route itself, `occupancy-vacancy`, AGREED. |
| m2-reports-manager | `run1/`, `run2/` | see section 3 |

## 3. What the planted runs prove, route by route

**THE PLANT IS IN THE COMPARED PAYLOADS, not merely in the databases.** Every PASS run was taken
with `--dump-bodies`, and each run directory carries the census (`PLANT-IN-COMPARED-BODIES.txt`) and
the body files that hold the planted Unit. A plant paged out proves nothing, so here is where it
landed:

| Route | The plant in the compared pages | Both engines |
|---|---|---|
| `GET /api/v1/admin/owners/:ownerId/units` (m2-core-admin) | **index 0 of page 1**, 10 rows, the building-less Unit FIRST ascending exactly as MongoDB sorts a missing relation | 200/200, same rows, same order |
| `GET /api/v1/admin/reports/occupancy-vacancy` (m2-admin-reports) | **index 0 of 49 rows**, `building: "-"`, identical row content | 200/200 |
| `GET /api/v1/manager/owners/:ownerId/units` (m2-core-manager) | **ABSENT, on both engines, in all of its compared requests** - `requireManagerScope` filters Units to `buildingId IN (the manager's buildings)` and a building-less Unit matches no such list | 200/200, identically without it |
| `GET /api/v1/manager/reports/occupancy-vacancy` (m2-reports-manager) | **ABSENT, on both engines** - the report's scope is the same `buildingId: { in: scope.buildingIds }` (occupancy-vacancy.service.ts) | 200/200, identically without it |
| (bonus, same lane as the manager hold) `GET /api/v1/property-owner/units` and `GET /api/v1/manager/owners/:ownerId` | present at index 16 of 17 on BOTH engines - the m2-core-manager lane does carry the planted Unit into compared payloads, through reads whose scope is the owner rather than the manager's buildings | 200/200, same content |

**The two manager routes cannot be exercised by ANY plant.** That is not an argument, it is the
scope filter: `managerBuildingIdFilter` yields `{ buildingId: { in: [...] } }`
(`OwnerProfileController.activeOwnershipWhere`), and `getOccupancyVacancyReport` applies
`{ buildingId: { in: scope.buildingIds } }` whenever the principal is scoped. A Unit with no
`buildingId` is outside every such list on both engines. PR #52 met the same wall on
`manager/unit-assignments` and the coordinator accepted the same discharge: the defect is in a
SHARED site, the admin arm exercises it, and the manager arm re-runs clean from nothing with the
plant present in its fixture. Both manager lanes did exactly that here, and their databases prove
the plant was there: `Unit 49 / Ownership 49 / RentalProfile 49, byte-identical sha256 on the source
copy and the compared MongoDB side` (m2-reports-manager run 1's drift output).

## 4. The second defect the plant found (and why one hold stays)

`GET /api/v1/admin/reports/occupancy` - the occupancy SNAPSHOT, which neither ticket 68 nor 69
touches - answers **totals.total 48 on MongoDB and 49 on PostgreSQL** with the plant present, and
four building rows against five. Measured to its cause with the engines' own primitives
(`scripts/m2/measure-missing-building-groupby.mjs`, output in `admin-reports/second-defect/`):

```
groupBy(["buildingId"])                         MongoDB 5 groups (one null, count 1)   PostgreSQL 5 groups (one null, count 1)
count({ where: { buildingId: null } })          MongoDB 0                              PostgreSQL 1
count({ where: { buildingId: { isSet: false }}}) MongoDB 1                              (no such operator)
```

**A `{ field: null }` filter does not match a MISSING field on MongoDB.** `occupancy.service.ts`
adds its building-less rows under exactly that filter, so on MongoDB it adds none and the Unit
vanishes from the report; PostgreSQL does what the file's own ADR-028 comment intends. It is the
`isSet` family one level deeper - the site does not contain the word `isSet`, so no sweep could see
it - and it is recorded as **F10** in `findings/BROKEN-81-CAUSES.md`, dated, with the fix direction
the measurement proves. It is NOT declared and NOT waved through: declaring it would turn a live
defect into expected breakage, so `/api/v1/admin/reports/occupancy-vacancy` STAYS HELD, re-cited to
that cause (ticket 76, written in this PR), even though the held route’s own comparison is clean in the same run.

## 5. The holds and the gate

See `HOLDS-AND-GATE.md` in this directory.
