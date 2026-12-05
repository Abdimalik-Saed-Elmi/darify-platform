# Ticket 85, steps 2 and 3: the by-name band, measured (5 December 2026)

Ticket: `docs/docs/plans/migration/85-the-by-name-band-six-covered-routes-order-differently.md`.
Step 1 (resolving the band) is NOT done here. No column was converted; `0003`/`0004`, every
migration and `scripts/held-routes.json` are unchanged.

## Step 2: do the band's columns order identically under `en_US.utf8` and `COLLATE "C"`?

**Yes, all nine, on every value there is. Exit 0.**

`apps/api/scripts/m2/prove-by-name-band-collation.mjs` reads every document of each column's
collection from the shared fixture `sukaan_b23_test` (one `find` each, read-only), loads the distinct
values into a TEMP table of a scratch PostgreSQL database `t85_probe` (created `en_US.utf8`, libc
provider, the collation of every lane database), and asks PostgreSQL for both orders. With
`--lane-prefixes=m2_,rrw_` it also reads, in READ ONLY transactions, the distinct values of the same
columns from every `m2_*`/`rrw_*` lane database on the server (50 in the committed run; 55 in an earlier run the same evening, with the same values - a sibling wave creates and drops lane databases), because a lane's own write routes add values the
fixture lacks and a GET compared after them sorts those too. Chosen over a lane copy: no lane holds
all nine tables' values, and the lanes are read anyway for their extra values and their columns'
actual collation (`(database default)` on all nine columns in every lane read).

| Column | Fixture rows | Values measured | Identical? | Why |
|---|---|---|---|---|
| `account.name` | 4 | 5 (+ `Waberi Heights OA - Salaam Bank` from 3 association lanes) | yes | decided by upper-case initials C<E<P<S<W |
| `allowance.name` | 1 | 1 | yes, **vacuous** | one value |
| `company.name` | 1 | 1 | yes, **vacuous** | one value |
| `deduction.name` | 0 | 0 | yes, **vacuous** | no rows |
| `designation.name` | 0 | 0 | yes, **vacuous** | no rows |
| `expense_category.name` | 6 | 6 | yes | upper-case initials; `Office`/`Other Expenses` decided at `f`/`t`, both lower-case, nothing ignorable before |
| `assoc_associations.name` | 0 | 2 (lane-only) | yes | `B` < `W` |
| `core_persons.name` | 8 | 10 (+2 from `m2_sales_settings_pg`) | yes | upper-case initials, then same-case letters |
| `subscription_plan.name` | 4 | 4 | yes | upper-case initials E<P<S<U |

Every adjacent pair in `"C"` order is decided by two letters of the same case (or two digits) with
no space, punctuation or non-ASCII character before the difference; there are no case-only or
punctuation-only distinctions. That is the condition under which a libc `en_US` comparison and a
byte comparison cannot disagree, and because the adjacent pairs agree the whole orders agree. `"C"`
also equals MongoDB's own `sort({name: 1})` on every column. Agreement on the full set covers every
subset, so every company-scoped, filtered or `includeInactive` read.

**Read the vacuous rows plainly:** four of the brief's six columns have 0 or 1 values, so their
covered GETs (`/admin/hrm/allowances`, `/admin/hrm/deductions`, `/admin/hrm/designations`,
`/global/companies/billing`) cannot exercise order on this fixture at all. "Latent" is measured for
them only in that sense.

Outputs: `probe-fixture-and-lanes.json` (the verdict run, exit 0).

### The probe can say 1

`probe-red-arm-transcript.txt`, on a scratch copy of the nine collections in a mongod of its own
(127.0.0.1:27471, db `t85_scratch`), never the shared fixture:

| Arm | What | Exit |
|---|---|---|
| A | copy, nothing planted | 0 |
| B | `Designation` += `accountant`, `Zakat Officer` (order decided by case: `en_US` a<z, `"C"` 0x5A<0x61) | **1**, names the pair and `GET /api/v1/admin/hrm/designations` |
| C | plant removed | 0 |
| D | pointed at a shared lane database (`m2_global_pg`) | 2, refuses before writing |

## Step 3: the narrowed route lists

`apps/api/scripts/m2/narrow-by-name-band-routes.ts`, output `narrowed-get-routes.json`, **exit 1 =
routes were ADDED**. It walks each committed site to its enclosing function, then that function's
callers transitively (a reference counts only in its own file or a file importing the name), and
keeps a route iff a function of that closure IS, by object identity, a handler in the route's chain
on the application's own route table (980 routes, 11 mounts). Identity rather than name, because
`handle(...)`-wrapped exports are anonymous. Route files calling a closure function inline would be
invisible to that and are a refusal; there are none.

Covered set: `covered-route-set-452.json`, emitted by `scripts/coverage-across-refs.mjs
--covered-routes=` at `origin/main` `17829ba6` (gate line in `coverage-gate-line.txt`: COVERED 452,
exit 0).

| Column | Upper bound (all methods) | Narrowed GETs, all COVERED | Added |
|---|---|---|---|
| `account.name` | 12 | `/admin/financial/accounts`, `/manager/financial/accounts`, `/admin/accounting/opening-balances`, `/admin/accounting/reports/health-check` | **2** |
| `allowance.name` | 5 | `/admin/hrm/allowances` | 0 |
| `company.name` | 9 | `/global/companies/billing` | 0 |
| `deduction.name` | 5 | `/admin/hrm/deductions` | 0 |
| `designation.name` | 5 | `/admin/hrm/designations` | 0 |
| `expense_category.name` | 26 | `/admin/expenses/categories`, `/manager/expenses/categories` | 0 |
| `assoc_associations.name` | 0 | `/admin/associations` | **1** |
| `core_persons.name` | 0 | `/admin/persons` (a `take` of 20) | **1** |
| `subscription_plan.name` | 0 | `/global/plans`, `/global/plans/features`, `/global/plans/for-sale` | **3** |

Paths are under `/api/v1`. 15 GETs in all, 7 of them added. One write route also runs an ordering
read (`POST /api/v1/admin/accounting/opening-balances/confirm`, through `gatherOpeningLines`); it is
reported, not counted. Removed from the upper bound: every POST/PUT/DELETE, every `/:id` GET, and
`company.name`'s `/global/companies/:id/memberships` and `/billing/settings`.

**The upper bound was not one (F17 in `../BROKEN-81-CAUSES.md`).** Ticket 64's attribution gives
NO route to a site in a service file, so:

- `account.name` gains `GET /api/v1/admin/accounting/opening-balances` and
  `GET /api/v1/admin/accounting/reports/health-check` (both COVERED);
- the three columns the ticket says "serve no route" each serve COVERED GETs:
  `assoc_associations.name` -> `GET /api/v1/admin/associations`; `core_persons.name` ->
  `GET /api/v1/admin/persons`; `subscription_plan.name` -> `GET /api/v1/global/plans`,
  `/plans/features`, `/plans/for-sale`.

And `core_persons.name`'s read (`src/areas/core/person-directory.service.ts:95`) is a `take` of 20
(max 50), which ticket 64's sweep recorded as not paged: past 20 pickable Persons in a company,
collation decides which rows the GET returns. On the fixture there are 8 (one is the company's own
Person, which the read excludes).

The closure can still over-attribute within GETs (e.g. `GET /global/plans/features` uses only the
feature definitions of `listPlansWithMatrix`, not its ordered plans).

## Environment, and cleanup

Worktree at `origin/main` `17829ba6`; fresh `node_modules` (`pnpm install --frozen-lockfile`), both
prisma clients generated. Scratch resources: PostgreSQL database `t85_probe` in `sukaan-pg`, mongod
dbpath C:/dev/t85-dbs/m27471 (outside the repository) on port 27471. Their removal is recorded in `cleanup.txt`.
