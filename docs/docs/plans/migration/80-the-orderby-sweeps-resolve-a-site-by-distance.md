# 80 — The orderBy sweeps resolve a site by distance, so every reach figure they published is a floor

**What is wrong:** tickets 57, 58, 63 and 68 each committed a sweep over `orderBy` call sites,
and each reach figure those sweeps printed has been read — by their reviewers, by `held-routes.json`
and by the tickets that followed — as the count of sites a seam changes. It is not a count. Three
copies of one resolver decide which Prisma model an `orderBy` belongs to by taking **the nearest
preceding `.<model>.find*(` delegate BY DISTANCE — and the distances differ per sweep, which PR
#61's review corrected in this ticket's first draft:

| sweep | ticket | how it resolves a site's model |
| --- | --- | --- |
| `sweep-orderby-nullable.mjs` | 63 | the nearest preceding delegate within **40 LINES** |
| `sweep-orderby-enum.mjs` | 57 | a lookback window of its own |
| `sweep-tied-order.mjs` | 58 | the nearest preceding delegate within **4000 CHARACTERS** (`:169-172`) — a different unit, the same class of error |
| `sweep-missing-relation-sorts.mjs` | 68 | **no resolver of its own**: it CONSUMES ticket 63's site list (`sweep-orderby-nullable.mjs --json --prove` is its declared detector, `:63`), so it inherits 63's blind spot wholesale rather than having one |

So "40 lines" is 63's number, not the class's, and 68's exposure is inheritance rather than a copy.
In every case the defect is the same: a distance decides attribution, and:

- a site whose delegate call is further away than the window comes back with `model: null`, so none
  of its keys is classified against any model and it appears in NO class. `listInvoices`
  (`src/controller/admin/financial/InvoiceController.ts`) is exactly that site: its
  `prisma.invoice.findMany({` is **62 lines** above its own `orderBy`, because ticket 72 wrote a
  50-line comment between them. Ticket 63's sweep reports **57 such sites, 25 of them non-test**.
- COMMENT TEXT is swept as code. That same ticket-72 comment writes out
  `orderBy: { invoiceDate: "desc" }` and `{ id: "desc" }` as prose; those became 4 phantom
  "sites", and their braces unbalanced the walk that descends through relations — which is how the
  nested `payments: { orderBy: [{ paidAt }, { id }] }` site resolved to `Invoice` instead of
  `FinancialPayment`, i.e. to the WRONG TABLE for any per-column judgement.

Recorded as **F12** in `docs/docs/findings/BROKEN-81-CAUSES.md`, found by ticket 64 when its own
sweep — written in ticket 63's shape — FAILED on ticket 64's own required site.

**This is not shipped behaviour.** The ticket-63 seam is a runtime Prisma extension driven by the
DMMF, so it walks the `orderBy` of a site its sweep could not see. Ticket 68's fix is applied at
four named call sites by hand. Nothing a user can reach is broken by F12. What is broken is the
published inventory, and inventories are what these tickets' acceptance criteria were written
against ("the reach is a measurement", "the supplier lists must be on the list or the sweep is
wrong").

**The resolver that works** is already written and proven, in `scripts/m2/sweep-text-orderby.mjs`
(ticket 64): every delegate call in the file is read to its BALANCED end once, and each `orderBy`
is attributed to the INNERMOST call whose arguments contain it — no window, no distance, nothing to
tune — after comments are blanked (replaced by spaces, newlines kept, so every byte offset and line
number is unchanged). It also resolves the model THROUGH relations, so a nested `include`'s
`orderBy` is judged against the related model. On this tree it turned 411 "sites" into 407 real
ones and resolved the nested payments site to `financialPayment`.

**Blocked by:** None. Ticket 64 landed the working resolver; this ticket carries it to the siblings.

## Acceptance criteria

- [x] The balanced-call resolver and the comment blanking LIFTED OUT into one shared module, so
      there is one resolver and not five: **`apps/api/scripts/m2/lib/prisma-read-sites.mjs`**,
      landed by ticket 64's PR #61 review round. It carries three routes to a model, two of which
      no existing sweep has: the enclosing delegate call, a `Prisma.<Model>…Input`-annotated
      variable's object graph, and a variable BOUND by being handed to a call as `where`. The
      sweeps below must be moved onto it rather than onto a fourth copy
- [ ] `sweep-orderby-enum.mjs` (57), `sweep-tied-order.mjs` (58) and `sweep-orderby-nullable.mjs`
      (63) each re-run on it; `sweep-missing-relation-sorts.mjs` (68) needs no resolver change but
      must be re-run AFTER 63's, because 63's output is its input, each N+1 plant still
      caught and each negative still clean (the plants are the proof the rewrite did not loosen
      anything)
- [ ] Each sweep's BEFORE and AFTER figures committed side by side, per class and per file, so
      every number those tickets published can be re-read with its correction
- [ ] Every site that the 40-line lookback dropped, judged: does it fall in a class its ticket's
      seam already covers (the DMMF-driven seams: 57, 63), or is it a NEW site needing the
      hand-applied fix (68's four sites are named by hand — a fifth would be a defect, not a
      bookkeeping change)
- [ ] A site planted deliberately beyond EACH sweep's own window (40 lines for 63, 4000 characters
      for 58) from its delegate is caught by every rewritten
      sweep, and the same plant is shown NOT caught by the resolver being replaced — the two-way
      proof that the rewrite is the thing that fixed it
- [ ] Any ticket whose acceptance criteria quote a reach figure that moves, re-quoted in that
      ticket with a citation to this ticket's report
