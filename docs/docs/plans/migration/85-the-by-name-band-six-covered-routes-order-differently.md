# 85 — The by-name band: six COVERED routes sort on columns whose collation is unresolved

> **Number note.** This file is the ticket that `64-text-collation-matches-mongo.md`,
> `78-a-missing-field-and-an-explicit-null-are-the-same-thing.md`,
> `87-the-insensitive-refusal-does-not-walk-nested-not.md` and `scripts/held-routes.json` all cite as
> "ticket 85". It was referenced into existence by those documents and never written — the
> coordinator promised it in three briefs and did not write it, which is how a number came to name
> two subjects. PR #69 moves the unrelated file that had taken 85 to **89**. Until that lands the
> plan directory briefly shows two `85-*` files; this is the one the citations mean.

## What is true, measured

Ticket 64 split the text columns into bands by what the code actually does with them. Nine columns
fell into a **by-name-only** band: the site resolver could not resolve which model they belong to, so
they were neither converted to byte collation nor confirmed safe to leave. `COLLATE "C"` was NOT
applied to them. Measured against the coverage gate's own emitted covered-route set, over the
application's own Express route table (980 routes, 11 mounts):

- **6 of the 9 are read by COVERED routes**: `account.name`, `allowance.name`, `company.name`,
  `deduction.name`, `designation.name`, `expense_category.name`. The other three serve no route.
- Covered GETs among them include `GET /api/v1/admin/financial/accounts`,
  `GET /api/v1/admin/hrm/allowances`, `GET /api/v1/admin/expenses/categories` and
  `GET /api/v1/global/companies/billing`.
- **0 of the 9 have a site on a PAGED read.** So the exposure is **ORDER, not membership** — no row
  can disappear, which is why none of these is held.
- Evidence: `docs/docs/findings/M2-text-collation-1203/option-c/by-name-band-routes.json`.

**It is not a regression anything introduced.** Before ticket 64 no text column collated `"C"`, so
these six already ordered differently from MongoDB, undeclared, and had done since the PostgreSQL arm
existed. Ticket 64's sweep is simply the first thing that ever counted them. They are counted in the
published COVERED 452 because their committed reports pass — the fixture's values in those columns do
not exercise the difference, exactly as `invoice.invoice_number` did not before ticket 72's probe.

**One caveat on the route lists, recorded by the worker that produced them:** attribution runs
handler name → exporting file → routes, so it OVER-attributes — POST/PUT/DELETE routes sharing a file
appear too. An upper bound cannot hide an affected route, but a narrower attribution would shorten
each list.

## Why it still needs doing

A covered route whose order silently differs from MongoDB is the thing Phase 1 exists to rule out.
Today it is latent: the data does not exercise it. "Latent" is only honest while somebody has
measured that the data does not exercise it — which is the probe below, and which nobody has run for
these six.

## What to build

1. **Resolve the band, which is the real fix.** These columns are unclassified because the insensitive
   sweep could not resolve their model — the same resolver weakness ticket 80 owns (a 40-line
   lookback, comment text read as code, and variables bound by being passed as `where`). Resolve the
   18 insensitive sites that mention them, so each of the 9 lands in a band that is already handled:
   order-only → convert with ticket 64's generator; order-and-search → the folded companion of
   ticket 64's step 3.
2. **Until then, measure the latency claim rather than asserting it** — the `invoice_number`
   precedent (`prove-invoice-number-shape.mjs`): a committed probe showing that every value in these
   six columns today orders identically under the database collation and under `C`, so "safe now" is
   evidence. If any value already differs, that route needs a declared difference or a hold, and this
   stops being latent.
3. **Narrow the route attribution** so each column names only the GETs that read it.
4. When a column is converted, its lane re-runs from nothing twice, as every ticket-64 conversion has.

**Blocked by:** nothing, but step 1 is cheapest after ticket 80's resolver work. **Related:** 64
(the split and the folded companion), 80 (the resolver), 87 (the seam's nested `not`).

## Steps 2 and 3, measured (5 December 2026)

Evidence: `docs/docs/findings/M2-by-name-band-1205/` (README there). Step 1 is untouched: no column
converted, no migration, `0003`/`0004` and `scripts/held-routes.json` unchanged.

**Two premises above are FALSE, and the narrowing is what showed it:**

- **It is 9 of 9, not 6 of 9.** `assoc_associations.name`, `core_persons.name` and
  `subscription_plan.name` do serve routes, and every one is a COVERED GET: their ordering sites sit
  in SERVICE files, and ticket 64's handler-name -> exporting-file attribution attributes no route at
  all to a file that exports no handler. `account.name` lost two covered GETs the same way. The
  "upper bound" was not one (cause **F17** in `docs/docs/findings/BROKEN-81-CAUSES.md`).
- **One site is a limited read.** `core_persons.name` is ordered by `searchPersons`
  (`src/areas/core/person-directory.service.ts:95`) with a `take` of 20 (max 50): past 20 pickable
  Persons in one company, collation decides WHICH rows `GET /api/v1/admin/persons` returns. Ticket
  64's sweep recorded it as not paged.

**Step 2 - the probe** (`apps/api/scripts/m2/prove-by-name-band-collation.mjs`, exit **0**): all
nine columns order IDENTICALLY under `en_US.utf8` and `COLLATE "C"`, over every fixture value AND
every value any of the 50 `m2_*`/`rrw_*` lane databases holds (lane writes add five values the
fixture lacks), and `"C"` equals MongoDB's own `sort({name: 1})` on every column. Every adjacent
pair in `"C"` order is decided by two letters of the SAME case with no space, punctuation or
non-ASCII character before the difference - which is why the orders agree, not only that they do.
**But four of the brief's six are VACUOUS on the fixture**: `deduction` and `designation` have 0
rows, `allowance` and `company` 1. Their covered GETs cannot exercise order at all, so "latent" is
honest for them only in the weakest sense. The probe says 1 when the data does: a planted
`accountant` / `Zakat Officer` pair in a scratch copy gave exit **1** naming
`GET /api/v1/admin/hrm/designations`; removed, exit **0**.

**Step 3 - the narrowed lists** (`apps/api/scripts/m2/narrow-by-name-band-routes.ts`, exit **1** =
routes ADDED): see `docs/docs/findings/M2-by-name-band-1205/narrowed-get-routes.json`.

## Acceptance criteria

- [x] A committed probe proving the six columns' current values order identically under both
      collations — or naming the values that do not (all nine; see "Steps 2 and 3, measured")
- [ ] The 9 columns resolved into order-only or order-and-search, with the measurement committed
- [ ] Each resolved column converted by the generator, or deliberately left with its reason recorded
- [x] Route attribution narrowed to the GETs that actually read each column (it ADDED 7 covered GETs)
- [ ] Any lane whose columns changed re-run from nothing twice; gate line quoted with its ref
