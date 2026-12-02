# m2-core-manager (27 read routes) re-run on the merged tree (ticket 55 + ticket 53), 2 December 2026

**Verdict: exit 1.** (`retake-verdict.log`, `scripts/m2/retake-core-manager.sh`, this lane's transcript turned into one driver.)

- **Undeclared:** 0. **Stale classes:** 0. **Status-disagreeing requests:** 5, all declared before this run and unchanged: `location` 200/404 and `units-of-measure` 200/500.
- **What fails it:** 3 `(order)` classes that MOVED. These are pre-existing on main and are not ticket 53's.

## Ticket 53's acceptance criterion: the utility routes
On 26 November all five answered 500 on PostgreSQL. Now they answer:

| route | mongo/postgres |
|---|---|
| utility/my-companies | 200/200 |
| utility/occupied-units | 403/403 |
| utility/units/:unitId/billing-context | 403/403 (x2) |
| utility/units/:unitId/pending-bills | 403/403 (x2) |
| utility/units/:unitId/statement-reminder-context | 403/403 (x2) |

## Declarations
The comparator named 34 classes STALE (`before-declarations-old/compare1/comparator-report.json`). Each was deleted with its cause:
- 12 utility classes: ticket 53;
- 18 `legacyId` / `LeaseTenant.companyId` classes: ticket 55's omit;
- 4 building-report 500 classes: the `isSet` translation already on main. Its two ids now compare under **2 `resolve-id` rules**, derived by `derive-resolve-id-rules.mjs` (`derived-rules.txt`), not written by hand.

## The 3 moved `(order)` classes: tie order, NOT ticket 53
- **Classes:** `manager/owners/:ownerId /data/ownerships/(order)`, `.../ledger /data/ownerships/(order)` and `property-owner/units /data/(order)`.
- **Build A** (`before-declarations-old/`): every class matched exactly.
- **Build B** (this verdict run): one more owner's list differs in order, so membership goes from 2 recorded to 4 found.
- **The data is the same:** the two from-nothing PostgreSQL builds are byte-identical (`cmp` of the sorted in-PostgreSQL measure). So the variance is in how a tied ORDER BY is executed per build.
- **It is stable within a build:** 3 more comparator runs against build B all FAIL the same way (`tie-order-same-build/summary.txt`).
- **Prior record:** hygiene-1126 recorded this finding ("order is a tie"); that branch never merged to main.
- **Left alone:** these classes are not re-recorded. `(order)` classes stay declared until their own ticket lands, and pinning build B's membership would only flake the other way. **NEEDS A RULING / its own ticket.**

## Harness attempts recorded, not hidden
- `retake-verdict-attempt1-mongo-client-path.log`: the migrator hard-coded `apps/api/node_modules/.prisma/client`, which pnpm does not create in this worktree. It now resolves `@prisma/client`, as the app does.
- `attempt2-wrong-harness-lane/`: the driver set `HARNESS_MOUNTS` but the harness reads `HARNESS_LANE`, so it served `m1c` and every route was 404. The driver now exports `HARNESS_LANE`.
