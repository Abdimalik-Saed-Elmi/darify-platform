# Brief 13: monthlyRent verification (PM-route characterisation)

Verdict: **no real response change.** The "always null" explanation is disproved: the real database never answered null for these records except the four plots.

On the real seeded database, the two routes answer byte-identically before step 9 (cf3f13d) and after it (5ec0066). 66 records were compared (20 list rows + 46 unit responses), with 0 monthlyRent differences. The 47 raw responses per tree are byte-identical (cmp).

Two parts of the claim are not borne out:

- "gained monthlyRent: null after step 9": false on the real database. `monthlyRent` is present before step 9 with the same value as after.
- "real Prisma already answered that key as null before step 9": false. Before step 9 the key holds the Unit's rent (numeric for 58 of 66 records); null is only the answer for 8 records (the Plot units without rent). The `monthlyRent: null` in the fixture comes from the in-memory fake row, which has no key.

Note on the mechanism: the fixture comment credits `attachRentalFields`, but neither tree's `src/controller/admin/owner/UnitAssignmentController.ts` calls it (0 references). After step 9 the value comes from `rentalValuesFor(readRentalProfiles(...))` (pm_rental_profiles); before step 9 it comes from the Unit row's `monthlyRent`. On this seed the two sources agree for all 46 units, so the responses match.

## Routes

- `GET /api/v1/admin/unit-assignments` (one call; list of 20 units with embedded assignment)
- `GET /api/v1/admin/units/:unitId/assignment` (one call per Unit in the seed: 46)

The two fixtures (`src/routes/admin/__fixtures__/pm-routes-at-9fad621.json` vs `pm-routes-at-b12-integration.json`, 430 routes each) differ only in these two keys, as the test documents.

## Setup

- Database: own mongod, 127.0.0.1:27194, dbpath `C:devsukaan-wt.mongo-b13-mr`, database `sukaan_demo`. Seeded once by `npm run demo:reset` run from `C:devsukaan-wt12-demo` with `DEMO_MONGO_PORT=27194` and `DEMO_MONGO_DBPATH` set (exit 0; 46 units, 46 pm_rental_profiles, 0 pre-existing data).
- After step 9: API from `b12-demo` at 5ec0066, same database, signed in as ahmed@gmail.com (company admin). All 47 calls returned 200.
- Before step 9: worktree `C:devsukaan-wt13-mr-pre` at cf3f13d (step 8's landing; ca78644 is step 9's, the next first-parent commit). node_modules copied from b12-demo, `prisma generate` run, API started on the same database with no migration or seed. All 47 calls returned 200.
- Raw JSON: `C:devsukaan-wt.b13-mr-scriptsout-pre` and `out-post`. Scripts in the same folder.

## Per-record values

| Route | Record | monthlyRent before (cf3f13d) | monthlyRent after (5ec0066) |
|---|---|---|---|
| GET /unit-assignments | unit-assignments.json[0] 6af294bb9790bf111ed3fda2 | null | null |
| GET /unit-assignments | unit-assignments.json[1] 6af294bd9790bf111ed3fde4 | null | null |
| GET /unit-assignments | unit-assignments.json[2] 6af294bf9790bf111ed3fe1b | null | null |
| GET /unit-assignments | unit-assignments.json[3] 6af294c09790bf111ed3fe43 | null | null |
| GET /unit-assignments | unit-assignments.json[4] 6af294729790bf111ed3f01d | 420 | 420 |
| GET /unit-assignments | unit-assignments.json[5] 6af294729790bf111ed3f024 | 420 | 420 |
| GET /unit-assignments | unit-assignments.json[6] 6af294729790bf111ed3f02a | 420 | 420 |
| GET /unit-assignments | unit-assignments.json[7] 6af294729790bf111ed3f030 | 420 | 420 |
| GET /unit-assignments | unit-assignments.json[8] 6af294729790bf111ed3f036 | 460 | 460 |
| GET /unit-assignments | unit-assignments.json[9] 6af294729790bf111ed3f03d | 460 | 460 |
| GET /unit-assignments | unit-assignments.json[10] 6af294729790bf111ed3f043 | 460 | 460 |
| GET /unit-assignments | unit-assignments.json[11] 6af294739790bf111ed3f049 | 460 | 460 |
| GET /unit-assignments | unit-assignments.json[12] 6af294719790bf111ed3f00c | 500 | 500 |
| GET /unit-assignments | unit-assignments.json[13] 6af294729790bf111ed3f013 | 500 | 500 |
| GET /unit-assignments | unit-assignments.json[14] 6af294729790bf111ed3f019 | 550 | 550 |
| GET /unit-assignments | unit-assignments.json[15] 6af294729790bf111ed3f01b | 550 | 550 |
| GET /unit-assignments | unit-assignments.json[16] 6af2946f9790bf111ed3efaa | 350 | 350 |
| GET /unit-assignments | unit-assignments.json[17] 6af2946f9790bf111ed3efb1 | 350 | 350 |
| GET /unit-assignments | unit-assignments.json[18] 6af294709790bf111ed3efb7 | 360 | 360 |
| GET /unit-assignments | unit-assignments.json[19] 6af294709790bf111ed3efbd | 360 | 360 |
| GET /units/:unitId/assignment | 6af2946f9790bf111ed3efaa (101) | 350 | 350 |
| GET /units/:unitId/assignment | 6af2946f9790bf111ed3efb1 (102) | 350 | 350 |
| GET /units/:unitId/assignment | 6af294709790bf111ed3efb7 (103) | 360 | 360 |
| GET /units/:unitId/assignment | 6af294709790bf111ed3efbd (104) | 360 | 360 |
| GET /units/:unitId/assignment | 6af294709790bf111ed3efc3 (201) | 450 | 450 |
| GET /units/:unitId/assignment | 6af294709790bf111ed3efc9 (202) | 450 | 450 |
| GET /units/:unitId/assignment | 6af294709790bf111ed3efcf (203) | 460 | 460 |
| GET /units/:unitId/assignment | 6af294709790bf111ed3efd5 (204) | 460 | 460 |
| GET /units/:unitId/assignment | 6af294719790bf111ed3efdb (301) | 480 | 480 |
| GET /units/:unitId/assignment | 6af294719790bf111ed3efe1 (302) | 480 | 480 |
| GET /units/:unitId/assignment | 6af294719790bf111ed3efe7 (303) | 480 | 480 |
| GET /units/:unitId/assignment | 6af294719790bf111ed3efed (304) | 480 | 480 |
| GET /units/:unitId/assignment | 6af294719790bf111ed3eff3 (401) | 650 | 650 |
| GET /units/:unitId/assignment | 6af294719790bf111ed3effa (402) | 650 | 650 |
| GET /units/:unitId/assignment | 6af294719790bf111ed3f000 (403) | 650 | 650 |
| GET /units/:unitId/assignment | 6af294719790bf111ed3f006 (404) | 650 | 650 |
| GET /units/:unitId/assignment | 6af294719790bf111ed3f00c (G01) | 500 | 500 |
| GET /units/:unitId/assignment | 6af294729790bf111ed3f013 (G02) | 500 | 500 |
| GET /units/:unitId/assignment | 6af294729790bf111ed3f019 (G03) | 550 | 550 |
| GET /units/:unitId/assignment | 6af294729790bf111ed3f01b (G04) | 550 | 550 |
| GET /units/:unitId/assignment | 6af294729790bf111ed3f01d (101) | 420 | 420 |
| GET /units/:unitId/assignment | 6af294729790bf111ed3f024 (102) | 420 | 420 |
| GET /units/:unitId/assignment | 6af294729790bf111ed3f02a (103) | 420 | 420 |
| GET /units/:unitId/assignment | 6af294729790bf111ed3f030 (104) | 420 | 420 |
| GET /units/:unitId/assignment | 6af294729790bf111ed3f036 (201) | 460 | 460 |
| GET /units/:unitId/assignment | 6af294729790bf111ed3f03d (202) | 460 | 460 |
| GET /units/:unitId/assignment | 6af294729790bf111ed3f043 (203) | 460 | 460 |
| GET /units/:unitId/assignment | 6af294739790bf111ed3f049 (204) | 460 | 460 |
| GET /units/:unitId/assignment | 6af294739790bf111ed3f04f (101) | 320 | 320 |
| GET /units/:unitId/assignment | 6af294739790bf111ed3f055 (102) | 320 | 320 |
| GET /units/:unitId/assignment | 6af294739790bf111ed3f05b (103) | 320 | 320 |
| GET /units/:unitId/assignment | 6af294739790bf111ed3f061 (104) | 320 | 320 |
| GET /units/:unitId/assignment | 6af294739790bf111ed3f067 (201) | 400 | 400 |
| GET /units/:unitId/assignment | 6af294739790bf111ed3f06d (202) | 400 | 400 |
| GET /units/:unitId/assignment | 6af294749790bf111ed3f073 (203) | 400 | 400 |
| GET /units/:unitId/assignment | 6af294749790bf111ed3f07a (204) | 400 | 400 |
| GET /units/:unitId/assignment | 6af294749790bf111ed3f080 (301) | 550 | 550 |
| GET /units/:unitId/assignment | 6af294749790bf111ed3f086 (302) | 550 | 550 |
| GET /units/:unitId/assignment | 6af294749790bf111ed3f08c (303) | 550 | 550 |
| GET /units/:unitId/assignment | 6af294749790bf111ed3f092 (304) | 550 | 550 |
| GET /units/:unitId/assignment | 6af294b89790bf111ed3fd26 (305) | 550 | 550 |
| GET /units/:unitId/assignment | 6af294b89790bf111ed3fd2c (306) | 300 | 300 |
| GET /units/:unitId/assignment | 6af294bb9790bf111ed3fda2 (Plot 14) | null | null |
| GET /units/:unitId/assignment | 6af294bd9790bf111ed3fde4 (Plot 14A) | null | null |
| GET /units/:unitId/assignment | 6af294bf9790bf111ed3fe1b (Plot 15) | null | null |
| GET /units/:unitId/assignment | 6af294c09790bf111ed3fe43 (Plot 15A) | null | null |

Records whose value differs (a number before, null after): none.

