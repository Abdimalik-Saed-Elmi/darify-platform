# 34 — Expand: minor-unit columns beside the floats

**What to build:** The new money representation exists beside the old one, so nothing breaks and no call site has moved yet. Money is integer minor units, percentages are integer basis points, and a rate is an integer in a named sub-minor scale - a utility rate at two decimal places would round 0.0085 per unit to 0.01, an 18% error on every metered bill. See ADR-056. This is the expand step of an expand-contract sequence: the migration batches follow, the contract step removes the old form.

**Blocked by:** 07 - The 169-field money verdict list, whose 169 verdicts and their scales this ticket's column types and names consume directly; 17 - Translate the schema to PostgreSQL, because integer minor-unit columns need a PostgreSQL schema to be added to. The old edge on 22 was deleted on 25 November 2026: the expand step changes no call site and removes no column, and this ticket's own third criterion - *"the gates are green with both forms present"* - is a thing to measure, not a precondition (`DEPENDENCIES.md`).

- [ ] Every field the verdict list calls money, a percentage or a rate has its new column, typed and named for its scale
- [ ] Conversion helpers exist in one place, with the rounding rule stated: a product of a quantity and a rate rounds to minor units once, at posting
- [ ] No existing column is removed and no call site is changed - the gates are green with both forms present
- [ ] A test proves a round trip through the helpers is exact for the boundary cases, including a rate with four significant decimals
- [ ] The money-verdict gate is rewritten in TypeScript here and reads the PostgreSQL schema, keeping all eighteen of its cases including the schema-side plants (ADR-053); the Python provisioning added at ticket 12 comes back out in the same change
