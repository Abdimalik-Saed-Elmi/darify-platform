# 76 — Every paged read gets a total order (F10's class, not F10's route)

**What to build:** ticket 72 fixed ONE paged read whose `orderBy` was not a total order, and in doing
so measured that the defect is not an engine-parity artefact but a **live product bug on MongoDB
alone**: `$sort` + `$limit` is a top-K sort that selects different tie members than the full sort, so
page 1 and page 2 of `GET /financial/invoices` covered **91 of 93 invoices — 2 returned on BOTH pages
and 2 on NEITHER** (BROKEN-81-CAUSES.md **F10**, 3 Dec 2026; measured identically on the read-only
fixture source and on a lane copy). A user clicking to page 2 saw one invoice twice and never saw
another. **Ticket 72 is the worked example; this ticket is the class.**

The next site is already named and is a MONEY read: `listPayments`
(`apps/api/src/controller/admin/financial/PaymentController.ts:348-353`) is `skip`/`take` with
`orderBy: { createdAt: "desc" }` and no tiebreak. `createdAt` is a millisecond, and payments recorded
in one deposit settlement share it, so **the same two payments can appear twice or vanish across a
page boundary today** — and unlike `invoiceDate`, `createdAt` is not even a day, which makes the
defect rarer and therefore worse: it will not show up in a fixture, it will show up in a reconciled
month.

**The shape of the fix is settled and must not be re-litigated per site.** A second key goes on the
query, on BOTH arms, chosen by measurement; the handler owns the total order; no comparator rule and
no mask can absorb a different SET of rows (ticket 58's `tiesBy` absorbs permutations of the SAME
rows and nothing more — PR #53's measurement).

**The trap this ticket exists to stop a worker walking into, measured on ticket 72:**
`{ id: "desc" }` is NOT a portable tiebreak. The PostgreSQL row id is `@default(cuid())` in
production and `sha256("m2|Invoice|<ObjectId>")` in the lane loaders — neither order-isomorphic to an
ObjectId — so ordering by `id` makes the two arms diverge **at the second row**
(`measure-tiebreak-portability.mjs`). `legacy_id` IS order-isomorphic and is NOT available: ADR-055
says application code never reads it. **Portability is per site and per column, and it is measured,
not reasoned.**

**And preservation is not on the table.** Ticket 72's layout control proved MongoDB's within-tie order
is a deterministic function of the collection layout through a non-stable blocking `$sort` — not the
scan order (`naturalEqualsObserved: false`, so `hint({ $natural: 1 })` does not reproduce it either)
— and the pre-fix captures proved it depends on the MATCHED SET, not on the rows: the same 31
invoices came back in a different relative order in a filtered and an unfiltered list. There is no
per-row value to reproduce, so every site here is an **intentional behaviour change, declared and
pinned at the new order**, exactly as ticket 72 did. Do not spend a cycle trying to preserve it.

**Blocked by:** nothing. Ticket 72 landed the method, the probes and the precedent (PR #58).

## Acceptance criteria

- [ ] **The inventory, from the sweep and not from reading:** `scripts/m2/sweep-tied-order.mjs`'s
      shape-A sites (an `orderBy` whose keys do not include a unique key of the model) **intersected
      with the paged reads** (`skip`/`take`, or a bare `take`, which cuts just as hard), committed as
      a list with each site's file, line, order keys and page size. The sweep's exit code is the
      verdict; a site reached only by a dynamic `orderBy` is counted apart and never dropped.
- [ ] **Each site judged, and the judgement recorded per site:** is its order already total (its keys
      include `id`, a single-field `@unique`, or every field of an `@@unique` the read is scoped by)?
      A site that is already total is recorded as such with the constraint named — that is a finding,
      not a skip.
- [ ] **A deterministic second key added where it is not total, portability MEASURED PER SITE** the
      way ticket 72 measured it: both arms read under each candidate, compared through `legacy_id`,
      with the candidate's residual ties counted. A TEXT key is registered with ticket 64 in the same
      change (pagination makes collation a membership question) and carries a shape probe like
      `prove-invoice-number-shape.mjs`.
- [ ] **The pages-cover-the-set property proven per fixed site**, on the engine and not in a fake:
      page 1 ∪ page 2 … = the whole list, no row on two pages, no row on none. Ticket 72's 91-of-93
      arithmetic is the template (`measure/mongo-pages-overlap.txt`), and the in-memory partition
      assertion is NOT a substitute — ticket 72's own planted control shows an in-memory engine
      cannot reproduce a top-K sort, so that assertion passes there by construction.
- [ ] **`listPayments` is in the first batch**, with its money evidence: the money lane's
      `moneytables` step and `assert-money-verdicts`, commands recorded beside their outputs.
- [ ] Each affected lane re-run **from nothing, twice**, with the classes the fix deletes removed on
      the comparator's own `judgement.classesStale` naming (`retire-stale-classes.mjs`), and any hold
      released in the same change.
- [ ] F10's row in `BROKEN-81-CAUSES.md` updated to point at this ticket for the class, with ticket
      72 left standing as the worked example.
- [ ] `tsc` clean; the harness boots (tsc alone proves neither a lane nor a handler edit).

## Not in scope

- `getOwnerLedger`'s `startDate`-only sort — KNOWN BUG 5's other half and mask register R4. It is
  **not paged**, so it is an order bug and not a membership bug; it belongs to whoever retires R4.
- Ticket 58's true ties (no defined order on either engine, same membership) and ticket 68's
  missing-relation sorts, which have their own tickets and their own seams.
