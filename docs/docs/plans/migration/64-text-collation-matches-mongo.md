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

> **Amendment (5 Dec, option C step 3 — THE MECHANISM, AND WHAT PHASE 2'S WRITERS MUST KNOW):**
> the owner's option C is built as two ORDERED migrations, and the second one adds columns that are
> maintained by PostgreSQL and **must never be written**.
>
> - `0003_text_collation_is_code_unit.sql` — `COLLATE "C"` on **64** columns: the 48 that are
>   compared and never searched insensitively, **plus the 16 that are both**.
> - `0004_text_search_folded_companions.sql` — `sukaan_case_fold` (MongoDB's `$options: "i"`, which is
>   Unicode SIMPLE CASE FOLDING, computed in SQL) and, for each of those 16, a companion
>   `<col>_folded text COLLATE "C" GENERATED ALWAYS AS (sukaan_case_fold(<col>)) STORED`.
> - The search rewrite is **one seam and zero call sites**: `src/lib/postgres-translated-fields.ts`
>   turns `{ field: { contains: s, mode: "insensitive" } }` into
>   `{ fieldFolded: { contains: caseFold(s) } }` on the PostgreSQL arm only. `orderBy` is untouched
>   and still reads the source column, which is why that column is `"C"`.
> - The two files are **ordered, not independent**: PostgreSQL answers
>   `cannot alter type of a column used by a generated column`, so 0003 must land first, and any
>   later re-collation of one of the 16 must DROP its companion first. The read-back in
>   `scripts/postgres-boot/apply-raw-ddl.js` proves the order held after the fact, by requiring every
>   companion's SOURCE column to collate `"C"`.
>
> **PHASE 2 WRITERS, THIS IS THE PART THAT CONCERNS YOU — and it is a hard database error, not a
> convention.** The 16 `*Folded` fields are declared in `schema.postgres.prisma` so Prisma can
> SELECT them. **A write that names one fails**, and nothing in the application catches it first:
>
> ```
> INSERT ... ("name_folded") ...   ERROR: cannot insert a non-DEFAULT value into column "name_folded"
> UPDATE ... SET "name_folded" =   ERROR: column "name_folded" can only be updated to DEFAULT
>                                  DETAIL: Column "name_folded" is a generated column.   (SQLSTATE 428C9)
> ```
>
> The same error arrives through Prisma: `prisma.supplier.create({ data: { nameFolded } })` and
> `prisma.supplier.update({ data: { nameFolded } })` both fail with 428C9. All four shapes are
> demonstrated, with their errors, in
> `docs/docs/findings/M2-text-collation-1203/option-c/step3/write-refusal-both-statements.json`
> (exit 0), together with the converse — a write that does *not* name the column is accepted and
> Prisma reads back the fold the database computed.
>
> This costs Phase 1 nothing, because Phase 1 never writes. A Phase 2 write path that includes one of
> these columns in a create or update payload **will hit that error at runtime**, on the PostgreSQL
> arm only. There is nothing to maintain: remove the field from the payload. Do **not** teach the
> translation layer to strip it — a Prisma global `omit` cannot strip writes anyway, and silently
> dropping the field would turn a loud error into a wrong answer nobody sees. The 16 fields carry
> this warning in their own `///` doc comments in `schema.postgres.prisma`, so it is in the type a
> writer autocompletes against.
>
> The companions are hidden from every response by the ADR-018 translation-added omit
> (`src/lib/translation-added-omit.ts`), which is a DMMF diff and therefore hid them the day the
> PostgreSQL client was regenerated — its pinned count moved from 155 to 171 and nobody listed them.
> A response carrying a folded column is a response MongoDB cannot produce.

> **Amendment (5 Dec — WHAT THIS TICKET FIXES AND WHAT IT LEAVES; read before quoting it as done):**
> fixed: the **48** comparison-only columns (order), and the **16** compared-and-searched columns
> (order *and* search, the latter now strictly closer to MongoDB than main — `lower()` under
> `en_US.utf8` diverges from MongoDB on 4 of 397 measured BMP pairs and the fold on 0).
> **Left: the 9 by-name-only columns** — `account.name`, `allowance.name`, `assoc_associations.name`,
> `company.name`, `core_persons.name`, `deduction.name`, `designation.name`,
> `expense_category.name`, `subscription_plan.name` — compared, but bearing the field name of an
> insensitive search whose model the resolver could not pin, so neither file touches them.
> **6 of those 9 are read by COVERED routes** (`account.name`, `allowance.name`, `company.name`,
> `deduction.name`, `designation.name`, `expense_category.name` —
> `option-c/by-name-band-routes.json`, exit 1), none of them on a paged read, so the exposure is
> ORDER and not membership. It is **not a regression this branch introduces**: on main no text column
> collates `"C"`, so those six already diverge from MongoDB today wherever a discriminating value
> exists, undeclared, and this ticket's sweep is simply the first thing to count them. The better fix
> is resolving their 18 insensitive-search sites so they leave the by-name band (ticket 80's resolver
> work); the band itself is **ticket 85**, taken separately. This ticket must not be presented as
> having fixed the whole class.

> **Amendment (5 Dec — A STALE RED CITATION, found by re-measuring the premise; an instance of
> ticket 83's class):** the handover for this work states that the lane "currently FAILS from nothing
> with 3 undeclared differences including `/data/length`" on `GET /api/v1/admin/suppliers`, citing
> `review-pr61/lane-sees-the-class/` (`RETAKE-EXIT-CODE 1`). **That evidence was true of commit
> f3d73b0b and is not true of the branch that cites it.** It was taken while 0003 collated EVERY text
> column; commit 91795214 then narrowed 0003 to the 48 comparison-only columns, which put
> `supplier.name` back on `en_US.utf8` — whose ctype folds non-ASCII exactly as MongoDB's `i` does on
> the measured pairs. So the lane's non-ASCII comparison was **GREEN** on `fix/64-text-collation-c`,
> and the red arm of this ticket's regression test had to be **manufactured** rather than inherited:
> `scripts/m2/plant-fold-rewrite-off.mjs`. Measured three ways on one database in
> `option-c/step3/three-states-of-the-same-column.txt` (`en_US.utf8` finds 1 row and sorts wrongly;
> `"C"` alone finds 0; `"C"` plus the companion finds 1 and sorts rightly). The lesson is ticket 83's:
> a committed FAIL is evidence about the code that produced it, and re-citing it after the code moved
> asserts something nobody measured.
