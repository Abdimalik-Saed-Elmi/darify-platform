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
