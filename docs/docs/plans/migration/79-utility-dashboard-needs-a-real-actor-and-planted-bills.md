# 79 — utility/dashboard: a real actor and planted bills, not two empty lists

**The ruling (owner, 5 Dec — RUN.md §4):** this hold is released only by exercising the route, not
by a green comparison of two empty lists.

**What is wrong.** `utilityBillPeriodWhere` (`UtilityPortalController.ts:153-171`) filters with

    OR: [ { billingPeriodStart: null }, { billingPeriodStart: { isSet: false } } ]

`isSet` is a **MongoDB-only** Prisma operator, so on PostgreSQL the query throws and a real
UTILITY_ADMIN with `periodMode=month` gets a **500**. The comparator never sees it: it reaches
`/api/v1/utility/dashboard` only as **403**, and `UtilityBill` holds **0 documents** in
`sukaan_b23_test` (measured 5 Dec), so there is no data to order or filter either way.

**Note the shape:** this is F11's mirror. Here the author wrote the *correct* MongoDB form, and it
is the `isSet` that breaks PostgreSQL. **Ticket 78's backfill removes the need for the clause
entirely** — once no document has a missing field, `{ billingPeriodStart: null }` alone is right on
both engines, and this becomes a one-line deletion.

## What to build

1. **A UTILITY_ADMIN actor in the comparator**, so the route answers **200** instead of 403. Record
   how the actor is provisioned and scoped; a 403-only comparison is what hid this defect.
2. **Planted UtilityBill rows** in the lane copy only (the source stays read-only), spanning the
   period boundary so the filter is actually decisive: rows with `billingPeriodStart` inside the
   window, outside it, and rows **carrying the pre-backfill missing-field shape** so the backfill's
   own effect is exercised rather than assumed.
3. **Delete the redundant `isSet`** once ticket 78 has landed, and prove the route by a harness boot
   plus two from-nothing lane runs with the plant present: statuses and bodies agreeing, the planted
   rows visible in the compared payloads on both engines (a plant paged out proves nothing).
4. **Release the last hold** in `scripts/held-routes.json` and quote the gate line with its ref.

**Blocked by:** ticket 78 (step 3 depends on the backfill; steps 1-2 can start immediately).

## Acceptance criteria

- [ ] UTILITY_ADMIN actor committed, route answering 200/200, with how it is scoped recorded
- [ ] Planted bills across the period boundary, including the missing-field shape, visible in the
      compared bodies on BOTH engines
- [ ] A control proving the defect first: the 500 reproduced on PostgreSQL before the fix
- [ ] `isSet` deleted; harness boots; two from-nothing runs PASS with reporter/exit-code agreement
- [ ] The hold released; gate line quoted with its ref and honest attribution
