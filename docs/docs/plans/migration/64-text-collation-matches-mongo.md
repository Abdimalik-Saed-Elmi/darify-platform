# 64 — Text sorts match MongoDB: collation is code-unit, not locale

**What to build:** PostgreSQL sorts text by the database collation (`en_US.utf8`); MongoDB
sorts by code unit. Lane 51 measured the difference live: an explicit `orderBy name` places
"BECO" differently on the two providers — 3 declared classes on the supplier lists
(`M2-maintenance-suppliers-1202`). The behaviour to preserve is MongoDB's, so sorted text
columns compare in code-unit order on PostgreSQL: `COLLATE "C"` on the translated `orderBy`
(the translation extension already walks every `orderBy` — ticket 63 uses the same seam for
NULL ordering), or per-column `C` collation in the schema where that is cleaner. Measure
which, then take one.

**Distinct from its siblings, one site can suffer several:** ticket 57 owns enum order,
ticket 58 tie instability, ticket 63 NULL ordering, this one text collation.

**The reach is a measurement:** every `orderBy` on a text column, named searches, per-file
counts, ref, N+1 plant. The supplier lists must be on the list or the sweep is wrong.
**Case sensitivity is part of the measurement**: Mongo's code-unit order is case-sensitive
(uppercase before lowercase) — the gate must prove the chosen fix reproduces that, not just
accent handling.

**Blocked by:** None — can start immediately.

## Acceptance criteria

- [ ] MongoDB's text ordering measured and committed (case, accents, digits — on the lane
      copy, both directions), not assumed
- [ ] The fix applied at one seam; Mongo arm untouched, pinned; `tsc` clean; harness boots
- [ ] The sweep committed with its N+1 plant
- [ ] Lane 51 re-run with its 3 collation classes **deleted**, status- and content-clean
- [ ] A planted locale-order regression on the Postgres arm is caught by a test the gate runs

> **Amendment (2 Dec, from PR #37 review):** pagination makes collation a MEMBERSHIP question, not only an order question — `listSuppliers` has `take: 500`, so above 500 rows the two providers return different RECORDS. The sweep must flag every sorted-and-limited text read, and the gate must prove a page boundary case.

> **Amendment (3 Dec, from PR #58 review — a NAMED SITE this ticket must cover):**
> `listInvoices` (`apps/api/src/controller/admin/financial/InvoiceController.ts`, served as
> `GET /api/v1/{admin,manager}/financial/invoices`) now orders by
> `[{ invoiceDate: "desc" }, { createdAt: "desc" }, { invoiceNumber: "desc" }]` — ticket 72's
> tiebreak — and `invoiceNumber` is **TEXT on a read that is PAGED** (`skip`/`take`). By the 2 Dec
> amendment above, that makes collation a MEMBERSHIP question here: if the two providers ever order
> two invoice numbers differently, the cut page returns different ROWS, which is exactly the defect
> ticket 72 was opened to fix. **So this site is registered with ticket 64 and the `COLLATE "C"` seam
> must cover it; the sweep must list it.**
> It is not broken today, and that is measured rather than assumed:
> `scripts/m2/prove-invoice-number-shape.mjs` (exit **0**, output and command in
> `docs/docs/findings/M2-invoice-tiebreak-1203/measure/`) scans every Invoice document of the
> snapshot — 93 of 93 match `^INV-\d{2}-\d{4,6}$`, one skeleton `INV-NN-NNNNNN`, one length, no
> non-ASCII, no lower case — and, the part that makes it sufficient, the distinct numbers sort
> IDENTICALLY by code unit and with their punctuation stripped, so no punctuation-level collation
> difference is expressible on this data. The named risk is a legacy or imported number missing the
> second hyphen (`INV25-0001` vs `INV-25-0002`): `'2' > '-'` by code unit, the other way under a
> locale that ignores punctuation at the primary level. That probe is what reddens when the premise
> stops holding, and **ticket 64's gate should exercise an invoice-number page boundary** alongside
> the supplier one, because the invoice read is the paged text sort with money in the row.
