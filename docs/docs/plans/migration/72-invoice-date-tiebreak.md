# 72 — A deterministic tiebreak for the invoice list

**What to build:** `listInvoices` (`apps/api/src/controller/admin/financial/InvoiceController.ts:260`)
is `orderBy: { invoiceDate: "desc" }` with NO SECONDARY KEY, over `skip`/`take` (line 258).
`invoiceDate` is a DAY, and 64 fixture invoices share a handful of days, so the order is not a
total order: wherever a page boundary crosses an `invoiceDate` tie the two engines CUT DIFFERENT
SETS, and the page is a different page on each arm. The shape is pinned as a known bug today —
`apps/api/src/controller/admin/known-bugs-row-order.test.ts:75` asserts the orderBy is exactly
`{ invoiceDate: "desc" }` ("KNOWN BUG 5, pinned until Phase 1"). Ticket 72 unpins it and gives the
list a deterministic second key.

**Measure Mongo's own tie order FIRST.** The second key is not a free choice: the Mongo arm is the
reference, so the ticket must measure which order MongoDB actually returns within an `invoiceDate`
tie group before any code changes — a probe over the fixture's tie groups, recorded next to its
output, the way `scripts/m2/measure-staff-building-order.mjs` recorded it for the staff sites. The
likely answer is `[{ invoiceDate: "desc" }, { id: "desc" }]`, but "likely" is not a measurement, and
a second key that does not match Mongo's own order replaces a cut-page difference with an order
difference on every page.

**PR #43's precedent (`port/tied-order-determinism`, ticket 58) is exactly this:**
`resolveStaffBuildingIdsForUser` (`apps/api/src/utils/staff-assignment.ts`) took a two-key
`createdAt, id` order BECAUSE THAT WAS MONGO'S MEASURED ORDER — measured by
`scripts/m2/measure-staff-building-order.mjs`, not assumed — and the default building went from
55/5 across 60 reads to 60/0 on both sides. Same method here, one route down.

**Both arms, and the Mongo arm pinned by bytes.** The key goes on BOTH engines' queries, not the
PostgreSQL arm alone; the Mongo arm's responses must be proved byte-identical before and after
(PR #52's discipline for the missing-relation sites). A tiebreak applied to one arm only is a new
difference, not a fix.

**The payoff:** this route carries **all 44 declared difference classes of the financial-manager
lane**, every one of them the same paged × non-total-order cause
(`apps/api/scripts/m2/expected-differences-financial-manager.json`; measured and re-pinned in
`docs/docs/findings/M2-financial-manager-unpark-1203/README.md`). Ticket 72's re-run deletes all 44
and un-holds `/api/v1/manager/financial/invoices` in `scripts/held-routes.json` — the last held
route of this lane, and the only route standing between the lane and a fully COVERED
financial-manager surface.

**The failure it prevents (not hypothetical — it already happened once):** a tie group straddling
the row-50/51 boundary of the default page (`limit 50 of 64`) re-deals the cut page when the data
is loaded afresh, the declared members move, and the lane re-parks on "N classes moved, re-pinning
is a reviewer's verdict" — which is precisely how the ticket 66 follow-up parked this lane on 2 Dec
and what the 3 Dec unpark had to measure its way out of. The ticket-58 `tiesBy` on the comparator
rule absorbs the per-build permutation of the UNCUT lists, but no comparator rule can absorb a
different SET of rows: only a total order in the handler can.

**Due:** before Phase 2 writes or any cutover traffic reaches `/financial/invoices`, and before the
next from-nothing re-run of the financial-manager lane — each such re-run currently re-measures 44
declared classes that this fix deletes outright.

**Blocked by:** nothing in code. PR #53 (the unpark) supplies the measurement, the re-pinned
declaration and the held-routes entry this ticket closes.

## Acceptance criteria

- [ ] Mongo's own within-tie order MEASURED on the fixture's `invoiceDate` tie groups and the
      probe's output committed, BEFORE the second key is chosen
- [ ] `listInvoices` orders by `invoiceDate` desc plus the measured second key on BOTH arms;
      `known-bugs-row-order.test.ts:75`'s KNOWN BUG 5 pin replaced by a pin on the new two-key
      orderBy (the bug is fixed, not un-pinned)
- [ ] The Mongo arm's responses byte-identical before and after, proved on a lane copy
- [ ] Exact-output tests: a tie group straddling the row-50/51 page boundary, `?page=1&limit=5`
      and `?page=2&limit=5`, and a `buildingId`-filtered uncut list
- [ ] The financial-manager lane re-run from nothing, twice, with the fix: comparator PASS with
      **zero** declared `/invoices` classes — all 44 deleted from
      `expected-differences-financial-manager.json`
- [ ] `/api/v1/manager/financial/invoices` removed from `scripts/held-routes.json` and the COVERED
      count re-quoted at the re-run's ref
- [ ] `tsc` clean; harness boots
