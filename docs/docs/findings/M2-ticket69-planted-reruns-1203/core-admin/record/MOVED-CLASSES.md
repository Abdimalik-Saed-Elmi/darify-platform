# The 33 declared classes that moved under the plant - measured

Ticket 69 requires the m2-core-admin lane’s moved declared classes to be re-recorded **with their
members measured**, not waved through. This page is that measurement, and the verdict is an exit
code, not this prose: `apps/api/scripts/m2/measure-moved-classes-core-admin.mjs` **exit 0**, output
in `moved-classes.txt`, machine-readable in `moved-classes.json`.

```
node apps/api/scripts/m2/measure-moved-classes-core-admin.mjs \
  --before=<expected-differences-core-admin.json as it is on origin/main> \
  --after=apps/api/scripts/m2/expected-differences-core-admin.json \
  --report=docs/docs/findings/M2-ticket69-planted-reruns-1203/core-admin/run1/comparator-report-run1.json \
  --report=docs/docs/findings/M2-ticket69-planted-reruns-1203/core-admin/run2/comparator-report-run1.json \
  --json=docs/docs/findings/M2-ticket69-planted-reruns-1203/core-admin/record/moved-classes.json
```

## What it asserts, and all four hold

| # | Assertion | Result |
|---|---|---|
| 1 | the class SET did not change | **0 added, 0 retired**; 57 before and after |
| 2 | every class’s member COUNT is unchanged | **0 of 57 changed** |
| 3 | every declared `membersSha` is re-derivable from a committed PASS report, by the comparator’s own rule, and **both** from-nothing builds derive the same value | both reports derive all 57 classes, every sha equal |
| 4 | no member names the planted Unit | **0 members** anywhere mention `T68-NO-BUILDING` |

Assertion 3 uses the comparator’s two rules verbatim - `normalisePointer` (normalisation.ts:273) and
`sha256OfLines` (expected-differences-judge.ts:239, which **sorts** the lines before hashing). That
sort is why the first cut of this script called 56 pins “not derivable” from the very runs they were
recorded on; the script now says so in a comment, because the next person to re-derive a pin by hand
will make the same mistake.

Assertion 4 is the whole explanation of the shape these moves have. **The plant contributes no
difference of its own** - the building-less Unit is identical on both engines at every pointer this
lane compares, so it is never a member of any class. It only changes WHERE the rows that already
differed sit: it sorts first on both arms (MongoDB puts a missing relation first, and ticket 63’s
seam writes `nulls: first` on the PostgreSQL arm for the nullable scalar `buildingId`), so every
other row on `GET /api/v1/admin/units` shifts by one index and each class’s members pair different
Units at the same slot. Same size, different content - which is exactly what the table below shows.

## The 33, every one of them on `GET /api/v1/admin/units`

917 members in all. Routes carrying a moved class: `/api/v1/admin/units` - one route, not spread.

| pointer | members before | members after | membersSha before | membersSha after |
|---|---|---|---|---|
| `/data/[]/annualRent` | 44 | 44 | `ec665f7fe6b4` | `4c55a8037366` |
| `/data/[]/bathrooms` | 30 | 30 | `5e5dcd97faf3` | `d9990413ceca` |
| `/data/[]/building/id` | 48 | 48 | `28d83cc3cd15` | `07e531908899` |
| `/data/[]/building/name` | 48 | 48 | `738820f5ec6d` | `e03d9bd09685` |
| `/data/[]/buildingId` | 48 | 48 | `e360a6577766` | `fc0b813bb3ee` |
| `/data/[]/createdAt` | 48 | 48 | `21165cfb8532` | `643673d68484` |
| `/data/[]/electricityMeterSerial` | 48 | 48 | `82f0b8f1ee5e` | `e8f617f4597b` |
| `/data/[]/floorNumber` | 24 | 24 | `2a77b5b9c06c` | `a760d7bd0d8a` |
| `/data/[]/id` | 48 | 48 | `14320e46a85f` | `f5e333deed78` |
| `/data/[]/kitchens` | 16 | 16 | `841a99e5d348` | `c897201d8538` |
| `/data/[]/leases/[]` | 20 | 20 | `8a49ecc4dea9` | `d7ce31457779` |
| `/data/[]/leases/[]/startDate` | 7 | 7 | `2e6778ac274a` | `f47ace053ad1` |
| `/data/[]/leases/length` | 20 | 20 | `a35e8930a4de` | `d8a3f25b4b36` |
| `/data/[]/monthlyRent` | 44 | 44 | `fc56089a471e` | `bb2586440906` |
| `/data/[]/occupancy` | 20 | 20 | `3597cad93563` | `d91d3669d89b` |
| `/data/[]/rooms` | 31 | 31 | `53e4aade3805` | `5e61f88d9135` |
| `/data/[]/serviceChargeOverride` | 4 | 4 | `d0092b486307` | `4d8b4fee87c6` |
| `/data/[]/sizeSqm` | 31 | 31 | `bfbd631b6a03` | `b8074394bd1e` |
| `/data/[]/status` | 20 | 20 | `ba1285aad88f` | `b4d8a24b06cd` |
| `/data/[]/unitNumber` | 28 | 28 | `f90949085e36` | `c1ea14ad8840` |
| `/data/[]/unitType` | 31 | 31 | `19dffa81c741` | `697474f699cd` |
| `/data/[]/unitTypeCatalog` | 14 | 14 | `d1c07ef944d7` | `38eaa9b3d7b5` |
| `/data/[]/unitTypeCatalog/bathrooms` | 17 | 17 | `96ba53ced5e8` | `071a66d77640` |
| `/data/[]/unitTypeCatalog/id` | 17 | 17 | `60cea2540113` | `315b8c42761c` |
| `/data/[]/unitTypeCatalog/kitchens` | 4 | 4 | `89189ac81fce` | `01317106d523` |
| `/data/[]/unitTypeCatalog/name` | 17 | 17 | `5202fcda95aa` | `69328873ea35` |
| `/data/[]/unitTypeCatalog/rooms` | 17 | 17 | `d36e71c5486c` | `7ff8a16b6607` |
| `/data/[]/unitTypeCatalog/serviceChargeRate` | 17 | 17 | `5bc1a3ef9bd0` | `9a67a1947c9d` |
| `/data/[]/unitTypeCatalog/unitSizeSm` | 17 | 17 | `a47b8d7905fe` | `4b1b8087d37b` |
| `/data/[]/unitTypeId` | 31 | 31 | `8b58f72225a8` | `db6b8b204839` |
| `/data/[]/updatedAt` | 48 | 48 | `60042cb64ecb` | `20b481cd0b60` |
| `/data/[]/usagePurpose` | 16 | 16 | `d218274c0e64` | `05615143c61d` |
| `/data/[]/waterMeterSerial` | 44 | 44 | `ccbf94f2f75e` | `de5355f3e0c4` |

## The 24 that did not move

- `/api/v1/admin/owners/:ownerId`: 8
- `/api/v1/admin/owners/:ownerId/ledger`: 6
- `/api/v1/admin/units/:unitId/history`: 5
- `/api/v1/global/companies/billing`: 3
- `/api/v1/global/company/get`: 1
- `/api/v1/global/company/get-by-id/:id`: 1

Those routes’ declared differences are byte-for-byte what main declares, under the plant, in both
builds. A lane-wide re-record that moved everything would have been the thing to distrust.
