# 87 — The search seam's refusal is top-level only, so a nested `not` keeps `mode: "insensitive"`

**Found by PR #68's review.** `postgres-translated-fields.ts:353` tests `v.mode === "insensitive"`
only at the **top level of a field filter**. So `{ name: { not: { contains: "ö", mode: "insensitive" } } }`
falls through to `out[renameOf(...)] = v` with `mode` still set — against a column that now collates
`"C"`. The result is an ILIKE that silently stops folding non-ASCII, which the comment at
`:311-317` promises cannot happen.

**No current exposure, measured:** `sweep-insensitive-text.json` shows that across the 16
companion-bearing columns the only insensitive operators in use are `contains` (×26) and `equals`
(×4) — none nested under `not`. And the existing test at `postgres-translated-fields.test.ts` covers
only the logical `NOT`, not a nested field-level one, which is why nothing caught it.

**Why it is worth a ticket anyway.** The seam's job is to make a `"C"` column's search behave like
MongoDB's. A path through it that carries `mode` onto a `"C"` column is the defect the seam exists to
prevent, and the next person to write a nested `not` on a name field gets it silently.

## What to build

- Walk nested `not` (and any other nested operator object that can carry `mode`) in the seam, **or**
  refuse any residual `mode` under a companion-bearing key — a loud refusal is better than a quiet
  ILIKE, and the house rule is that an invariant must be enforced rather than commented.
- A test for the nested field-level `not`, not only the logical one.
- Re-run the sweep so the census records operator shapes under nesting, not just at the top level.

**Blocked by:** nothing. **Related:** ticket 86 (the same seam's fold), ticket 85 (the by-name band).

## Acceptance criteria

- [ ] Nested `not` handled, or residual `mode` refused; the choice stated with its reasoning
- [ ] A failing-before/passing-after test for the nested field-level `not`
- [ ] The sweep records nested operator shapes; its census re-taken
- [ ] `tsc` clean; the affected lane boots

## Measured outcome (6 December 2026, branch `fix/87-nested-not`)

Evidence: `docs/docs/findings/M2-nested-not-1206/`. Probe: `apps/api/scripts/m2/probe-nested-not-mode.ts`,
run against scratch databases of its own (a scratch mongod on its own port, `t87_probe`; PostgreSQL
`t87_scratch` built as a lane builds it, 0001 then `apply-raw-ddl.js`, PASS). It refuses any other
database. Model: `AuditLog.userName`, the one companion-bearing source that is optional on both engines,
so null and absent rows are part of the answer.

**The premise is half right.** The seam did pass the ticket's shape through with `mode` still on it. But
it was **never a silent ILIKE**: Prisma's `NestedStringFilter` has no `mode`, so **both engines reject**
`{ f: { not: { contains, mode: "insensitive" } } }` with ``Unknown argument `mode` ``
(`probe-nested-not-mode.before.json`, shape `modeInsideNot`, `BOTH-REFUSE`). The guarantee belonged to
an engine validator, not to the seam.

**The choice: refuse, not translate.** `refuseNestedMode` in `postgres-translated-fields.ts` refuses a
`mode` anywhere below the top of a companion-bearing key's filter, naming its path (`nested under
"not.not"`). Why not translate it: the shape is not valid Prisma on either engine, so there is no
MongoDB answer to reproduce. The shape Prisma *does* accept, with `mode` beside `not`, was already
refused by `foldedFilter` (`not` is not foldable). That refusal is kept on purpose, for a measured reason.
MongoDB answers those shapes **and matches the explicit-null row**. PostgreSQL's `NOT` drops NULL. So a
translation would have to reproduce that. All seven `not-beside-mode` shapes are `PG-REFUSES-WHAT-MONGO-ANSWERS`,
which is loud, and no route uses them.

**Test.** `postgres-translated-fields.test.ts`, three `ticket 87:` cases. The nested-`not` case was red
before the fix (`vitest-red-before-fix.json`: 40 passed, 1 failed, "expected function to throw an error, but it didn't").
It was green after (`vitest-green-after-fix.json`: 48 of 48 across the two translator test files). `tsc --noEmit` on apps/api: exit 0.

**Sweep.** `sweep-insensitive-text.mjs` now records each site's `nesting` (`top-level`,
`not-beside-mode`, `mode-under-not`), its `topLevelOperators` and an `operatorShapes` census. A
`mode-under-not` site fails its verdict. Census re-taken (`sweep-insensitive-text.json`): 99 non-test
sites, **99 top-level, 0 not-beside-mode, 0 mode-under-not**. The shapes are `contains` ×90, `equals` ×6,
and 3 non-Prisma `mode` keys that the ticket-64 heuristic already lets through. Proved both ways: a
planted `src/_plant87.ts` gave `mode-under-not: 1` naming `src/_plant87.ts:3` and resolving it to
`supplier.name` (`sweep-insensitive-text.plant-mode-under-not.json`). Removed, it gave 0. The sweep's
overall verdict is FAIL **on main too**: 9 unresolved sites, the resolver weakness tickets 80/85 own.
That is unchanged by this ticket, and the same sites resolve to the same columns.

**No route's answer moves.** No source site writes either nested shape (census above), and the
ticket's shape failed before too, on the engine. So no comparator lane was re-run. The supplier lane
boots: `HARNESS_LANE=m2-maintenance-suppliers` on PostgreSQL, 42 registrations, LISTENING, and
`GET /api/v1/admin/suppliers?search=Ö` answered 200 (`harness-boot-maintenance-suppliers.txt`).

**Found on the way, outside this ticket: every `not` on an optional field now differs by the null rows.**
The probe's controls are plain case-sensitive `not` filters with no `mode`, which the seam leaves
untouched: `{ userName: { not: "Plain" } }` and `{ userName: { not: { contains: "m" } } }`. MongoDB
returns the **explicit-null** row and not the absent one. PostgreSQL returns neither. Both controls are
`DIFFERENT`. Before ticket 78's backfill such a field was usually *absent*, and the engines agreed. After
it the field is an explicit null, and they do not. This is ticket 89's class, a predicate whose meaning
the backfill changed, and it is reported there rather than fixed here.

- [x] Nested `not` handled, or residual `mode` refused; the choice stated with its reasoning (refused)
- [x] A failing-before/passing-after test for the nested field-level `not`
- [x] The sweep records nested operator shapes; its census re-taken
- [x] `tsc` clean; the affected lane boots
