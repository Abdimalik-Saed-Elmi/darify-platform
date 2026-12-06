# 93 — A negation over a nullable column drops the null rows MongoDB returns

**Found by ticket 87's probe** (`apps/api/scripts/m2/probe-nested-not-mode.ts`, its two controls).
A plain `{ userName: { not: "Plain" } }` or `{ userName: { not: { contains: "m" } } }` on an OPTIONAL
field: MongoDB returns the row whose field is an **explicit null** (not the one where it is absent);
PostgreSQL returns neither, because SQL's `NULL <> 'x'` is NULL. Ticket 78's backfill made every unset
optional field on the shared fixture an explicit null, so every negation over a nullable column can
now answer with extra rows on MongoDB that PostgreSQL drops.

**Owner ruling (5 Dec):** a missing field and an explicit null are the same thing, and MongoDB is the
reference arm whose answer PostgreSQL must reproduce.

**Blocked by:** nothing. **Related:** ticket 87 (where it was found), ticket 89 (the backfill changed
the meaning of absence tests), ticket 63 (the same seam reproduces MongoDB's null ordering).

## What to build

- A census of every negation in `apps/api/src` (`not:`, `notIn:`, where-level `NOT:`, and the
  relation negations), each resolved to its model and field and classified required / optional.
- A measurement of MongoDB's semantics per operator shape, set vs null vs absent, on scratch databases.
- The fix at the seam (`postgres-translated-fields.ts`), not at 40 call sites. Test-first.
- Any site whose intent is genuinely "exclude nulls" listed for the owner, not decided.

## Acceptance criteria

- [x] Census committed as JSON with a deterministic generator
- [x] MongoDB measured for each shape (not scalar, not {contains}, notIn, NOT{}, none/every/isNot)
- [x] Seam fix; red before, green after
- [x] Route answers re-measured; lane re-run where the one at-risk site lives; coverage quoted

## Measured outcome (6 December 2026, branch `fix/93-not-on-nullable`)

Evidence: `docs/docs/findings/M2-not-on-nullable-1206/`.

### Census (`sweep-not-on-nullable.mjs` -> `sweep-not-on-nullable.json`)

Deterministic (two runs byte-identical, no timestamp). **176 negated leaves** in non-test `src/`:
`not` 126, `notIn` 28, `NOT` 13, `none` 9 (`every`/`isNot`: 0). Classified: **137 required** (cannot
hold NULL), **28 `is-set`** (`not: null`, IS NOT NULL on both engines), **1 optional**, 1 explicit
null arm (`hidden-traces.ts optionalFieldNotIn`, which already ORs a null arm beside its `notIn`),
1 link list (`User.utilityCompanyIds`, a join table on PostgreSQL), 3 `no-such-model` (`prisma.ticket`
and `prisma.systemFee` in `controller/global/system-fee/`, which neither schema has), 3 TypeScript
type annotations, 1 empty `none: {}`, **1 unresolved**: `utils/occupancy.ts:120`
`leases: { none: ACTIVE_LEASE_WHERE }`. Read by hand, its `status` is `Lease.status`, which is required.

**The one optional site:** `controller/admin/utility/utility-company.helpers.ts:266`
`listAssignableUtilityAdmins`, `NOT: { OR: [{ utilityCompanyId: X }, { utilityCompanyIds: { has: X } }] }`.
It serves `GET /api/v1/admin/utility-companies/assignable-users?excludeUtilityCompanyId=`. A UTILITY_ADMIN
with a null `utilityCompanyId` and no link is plainly assignable. MongoDB lists them and PostgreSQL did not.

**On the fixture** (`measure-not-on-nullable-fixture.mjs`, `countDocuments` only, read-only):
`User.utilityCompanyId` is an explicit null on **14 of 14** rows (0 set, 0 absent), but the fixture
holds **0 UTILITY_ADMIN users**. So the site's population is empty and no fixture route answer moves.
The utility-billing lane's planted actor carries a non-null `utilityCompanyId`, so it does not move either.

### MongoDB measured (`probe-not-on-nullable.ts`, 57 shapes, scratch mongod 27493 `t93_probe`, PostgreSQL `t93_scratch`)

MongoDB evaluates a filter against an explicit null with **two-valued** logic, and absent rows come
out differently again. It returned the absent row in **none** of the 57 shapes. Its truth for a null:

| leaf on a null field | MongoDB | PostgreSQL before |
|---|---|---|
| `not: v`, `not: {equals/contains/in/gt/not}`, `notIn`, `NOT {f: v}`, `NOT {f: {contains/in/gt/gte/startsWith}}` | **matches** | drops |
| `not: {notIn}`, `not: {lt}`, `NOT {f: {lt/lte}}`, `not: v` beside `startsWith` | no match | no match |
| `every {f: v}`, `none {f: {not: v}}`, `none {NOT ...}`, `isNot {f: v}`, `NOT {is {f: v}}` | two-valued | three-valued (differs) |
| **positive `lt`/`lte`** (no negation) | **matches** (BSON order puts null first) | drops |

Before the fix there were **28 DIFFERENT** shapes (`probe-not-on-nullable.before.json`). That count
includes ticket 87's two controls and the census site's own shape (`siteUtilityAdmins`: MongoDB
`[uNull]`, PostgreSQL `[]`).

### The fix (`postgres-translated-fields.ts`, `where()`)

Per leaf `{ f: F }` on a nullable scalar/enum column (DMMF `isRequired: false`, not Json, not a list),
using MongoDB's measured truth for null (`nullTruth`):

- null **satisfies** F, and F is a negation or sits inside one: `{ OR: [{ f: F }, { f: null }] }`;
- null **fails** F and F sits inside a negation (NOT, `every`, `isNot`): `{ AND: [{ f: F }, { f: { not: null } }] }`.

`some`/`none` reset the context (EXISTS). `is` inherits it. Left exactly as written: required columns,
`f: null`, `equals: null`, `not: null`, cursors, `having`, the unique wheres of nested writes, and any
shape whose MongoDB truth was not measured.

**Red/green.** `vitest-red-before-fix.json`: 42 passed, **4 failed** (the four `ticket 93:` cases that
exercise the rewrite). `vitest-green-after-fix.json`: **53 of 53** across the two translator files.
`tsc --noEmit` exit 0. Probe after the fix (`probe-not-on-nullable.after.json`, exit 0): **0 DIFFERENT**,
4 carried, below.

### Carried, not fixed: questions for the owner

1. **A positive `lt`/`lte` on a nullable column matches null on MongoDB** (`plainLt`, `plainLte`,
   `dateLt`). It is not a negation, so the seam leaves it alone. The census's `positiveLtLte` section
   holds 143 sites: 116 required, 2 optional, both `Lease.endDate` in the two lease jobs, and both
   already guarded by `not: null`, so they are safe. 25 are unresolved by the resolver (date-range
   builders). Should the seam reproduce MongoDB here too? That would make every open-ended `lt`
   range include the null rows.
2. **`NOT { rel: { every: ... } }`.** MongoDB's connector answers it as `every { NOT ... }` and returns
   a company with no overrides while dropping a mixed one. That is not a null question and no site writes it.
3. **Absent is not null on MongoDB.** The ruling makes them one thing, but MongoDB never returns the
   absent row under a negation. A row written by MongoDB-arm Prisma after the backfill, with the
   optional field omitted, is ABSENT again. A re-run backfill is what keeps the two arms agreeing.

No site's intent was found to be "exclude nulls" under a negation. The one optional site wants the nulls.
