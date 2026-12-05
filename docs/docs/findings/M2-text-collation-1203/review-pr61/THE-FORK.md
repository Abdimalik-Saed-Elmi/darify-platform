# PR #61's review found a blocking defect, and the overlap measurement turns it into a decision for the owner

**The claim PR #61 was built on is false.** `gen-text-collation-ddl.mjs` and the findings README both
said `COLLATE "C"` "can only remove a difference between the two arms, never add one". It adds one.

## 1. What is actually true, measured twice

Re-measured by hand on this project's own container and then made an arm of
`scripts/m2/measure-text-collation.ts` so it is tested on every run rather than asserted
(`ctype-remeasured-by-hand.txt`, `measure-text-collation-with-ctype-arms.json`, exit 0, 13 checks):

| probe | `en_US.utf8` | `COLLATE "C"` |
|---|---|---|
| `'Ä' ILIKE 'ä'` | **true** | **false** |
| `lower('ÄÉÖ')` | `'äéö'` | **`'ÄÉÖ'`** |
| `'A' ILIKE 'a'` (ASCII control) | true | true |
| `=`, `LIKE` | unchanged | unchanged |

`ILIKE` and `lower()`/`upper()` fold case through the collation's **ctype**, and `C`'s ctype folds
ASCII only. Equality, `LIKE`, regex ranges, `DISTINCT` and unique constraints are genuinely
unaffected — `en_US.utf8` is deterministic, so equality was already byte equality — and `ALTER TYPE`
rebuilds the indexes. **Only the case-folding half was wrong, and it was wrong because all eight of
the original arms were ordering arms.**

**MongoDB does fold non-ASCII**, which is what makes it a divergence rather than a quirk:
mongod 8.2.5, `$regexMatch` with `options: "i"` — what Prisma's MongoDB connector compiles
`mode: "insensitive"` to — matches `Ä` against `/ä/i`.

So the end-to-end effect, on the lane's own planted data, through the application's own query shape:

| `supplier.findMany({ name: { contains: "öm", mode: "insensitive" } })` | result |
|---|---|
| MongoDB (the reference) | `["Ömer Supplies", "ömer Supplies"]` |
| PostgreSQL, `en_US.utf8` | `["Ömer Supplies", "ömer Supplies"]` — **agrees** |
| PostgreSQL, `COLLATE "C"` | `["ömer Supplies"]` — **disagrees, drops the capital-Ö row** |
| the same search spelled `"om"` (ASCII control) | all three return `["Omer Supplies"]` |

**The migration converts an agreement into a divergence**, and on a paged read that is a MEMBERSHIP
difference with money in the row — the defect class tickets 64 and 72 exist to kill.

## 2. The overlap, which is what decides the fix (`measure-text-column-roles.json`, exit 0)

Every one of the schema's 1280 text columns, given its roles. `ORDERED` from
`sweep-text-orderby.mjs`, `INSENSITIVE` from the new `sweep-insensitive-text.mjs`, `CURSORED` and
`RANGED` swept by the roles script itself, all three on one shared resolver
(`scripts/m2/lib/prisma-read-sites.mjs`).

| role | columns |
|---|---|
| ORDERED | 72 (18 of them on a paged read) |
| CURSORED | 1 (`sms_message.id`) |
| RANGED | 1 (`financial_payment.payment_month`) |
| **compared (the union)** | **73** |
| INSENSITIVE, model resolved | 45 |
| INSENSITIVE, by name only (conservative) | +53 |
| **searched insensitively (union)** | **98** |
| **compared ∩ searched** | **13 resolved, 26 including by-name-only** |
| neither role | 1135 |

**THE ANSWER IS NON-EMPTY.** The thirteen columns that are both compared and insensitively searched:

| column | ordered on a paged read | searched on a paged read |
|---|---|---|
| `audit_log.user_name` | yes | yes |
| `building.name` | no | yes |
| `facility.name` | yes | yes |
| `inventory_item.name` | no | yes |
| **`invoice.invoice_number`** | **yes** | **yes** |
| `payment_method.name` | no | no |
| `sale_product.name` | no | yes |
| **`supplier.name`** | **yes** | **yes** |
| `unit.unit_number` | yes | yes |
| `unit_type.name` | yes | yes |
| `user.name` | yes | yes |
| `utility_company.name` | no | no |
| `utility_customer.house_no` | no | no |

Two of them matter more than the rest:

- **`invoice.invoice_number`** is exactly the column the reviewer predicted. Ticket 72's tiebreak
  orders by it and `InvoiceController.ts:249` searches it, both on the same paged read serving
  `/api/v1/{admin,manager}/financial/invoices`.
- **`supplier.name` is THIS TICKET'S OWN ROUTE.** `listSuppliers` orders by `name` *and* searches
  `name` with `contains` + `insensitive`, with `take: 500`. So ticket 64 cannot satisfy its own three
  held routes with one collation either. That is the clearest statement of the fork there is.

Recall was deliberately over-generous on the insensitive side: a column wrongly left out would be
given `C` and would silently break accented search, while one wrongly left in is only denied an
ordering fix. 53 columns are therefore included on the strength of their field NAME alone, where the
site's model could not be resolved, and they are reported apart. Four insensitive sites have no
resolvable key at all and are listed in the report
(`detail.insensitiveSitesWithNoKeyResolved`); any per-column split must read those four by hand
first.

## 2b. And the defect is visible at ROUTE level, not only in a column table

With a non-ASCII `?search=` added to the comparator's request set, the planted lane from nothing
gives `RETAKE-EXIT-CODE 1` and `FAIL (3 undeclared, 0 stale, 0 changed, 0 classes moved)`. The
report is `lane-sees-the-class/comparator-report-run1.json`, and the three undeclared differences
are:

```
GET /api/v1/admin/suppliers | suppliers search non-ASCII 'öm' | /data/length
GET /api/v1/admin/suppliers | suppliers search non-ASCII 'öm' | /data/0
GET /api/v1/admin/suppliers | suppliers search non-ASCII 'öm' | /data/(order)
```

`/data/length` is the one that matters: **the two arms return a different number of rows for the
same search**, on a COVERED route, caused by this branch's own migration. Every search request this
lane issued before was ASCII, and `C` folds ASCII exactly as the locale does, which is why no run
had ever seen it.

Note on the counts above: the figures in §2 are **columns**, not routes. The only route-count
evidence in this document is the comparator report just cited.

## 3. What this is not

It is **not** a preference to resolve here, and it is not resolved here. A single column cannot be
byte-ordered and locale-folded at once, so these thirteen force a choice between two things the
migration brief treats as equally binding: *preserve MongoDB's order* and *preserve MongoDB's
answer*. That is an owner's call.

## 4. The candidate resolutions, with what each costs

Written out so the owner has the options and their prices, not so one of them is adopted.

### A. Split the column set, and declare the 13 (with their routes held)

`C` on the 60 compared-only COLUMNS (`comparisonOnly` in
`review-pr61/measure-text-column-roles.json`; these are columns, not routes), database default on
the 98 searched ones, and for the 13
intersection columns `C` plus a DECLARED divergence on insensitive search, with every route that
searches one of them HELD until it has a ticket.

- **Cost:** the holds. `supplier.name` is searched by this ticket's own three routes, so all three
  go straight back into `held-routes.json` and ticket 64 releases **nothing** — COVERED stays at
  main's 447 rather than 450. `invoice.invoice_number` additionally puts
  `/api/v1/{admin,manager}/financial/invoices` back under a hold that ticket 72 just cleared, so the
  figure would likely fall **below** 447. The 13 columns' routes need counting before the number is
  quoted.
- **Gain:** nothing is silently wrong; every divergence is declared and owned.

### B. Split the column set, and give the 13 to SEARCH rather than to ORDER

`C` on the same 60 compared-only COLUMNS (`comparisonOnly` in
`review-pr61/measure-text-column-roles.json`); the 13 keep the database default, so insensitive
search keeps
agreeing and their ORDER keeps diverging.

- **Cost:** ticket 64's three routes stay held for the ORDER reason they are held for now — again
  **no release**, because `supplier.name` is one of the 13. `invoice.invoice_number` keeps the
  order divergence ticket 72's tiebreak was chosen to remove, and on a paged read that is a
  membership difference, so ticket 72's hold release may need revisiting too.
- **Gain:** no new divergence is introduced. This is the smallest change from today's main.

### C. Stop asking one collation to do both: `citext`, or an explicit `COLLATE` per query site

Give the 13 columns `C` for ordering and make insensitive search collation-independent — either by
normalising on both sides (compare `lower()` of a `C` column against a `lower()`ed needle, which
needs the *same* folding on both engines and therefore an ICU or application-level fold, not libc's)
or by moving those searches to a `citext`/expression index.

- **Cost:** real engineering, and it is NOT expressible through Prisma's `mode: "insensitive"` —
  the same wall this ticket already measured for `orderBy`. It would need a query seam (a `$queryRaw`
  path or a generated expression column) at 103 call sites, or a schema change on 13 columns plus a
  Prisma native-type attribute the generator currently refuses. It also needs its own measurement
  that the chosen fold matches MongoDB's for the whole BMP, not just for `Ö`.
- **Gain:** both properties, permanently, with no holds.

### D. Keep PR #61 as it stands and declare the search divergence globally

- **Cost:** 98 columns' insensitive searches silently stop matching accented text on PostgreSQL,
  including `areas/pm/person-links.ts:51`, which matches a PROPERTY_OWNER by `email` + insensitive
  and is **not even an A/B question** — it is a user-visible failure to find a person on the
  PostgreSQL arm. Every route that searches one of the 98 would have to be held for this to be
  honest, which is far more than the 3 this ticket releases.
- **Gain:** none that the other options do not have. Recorded for completeness because it is what
  the branch does today, and it is the option this write-up exists to prevent being taken by default.

## 5. What has already been fixed on this branch, whatever the owner decides

- The false invariant is **deleted** from the generator, the findings README and the
  `held-routes.json` comment. An invariant that is not measured must not be written as one.
- `measure-text-collation.ts` has the ILIKE, `lower()`, ctype and both-engine insensitive-search
  arms, so the invariant is tested on every run. It is a PASS **because it now asserts the
  regression**, not because the regression is gone.
- `sweep-insensitive-text.mjs`, `measure-text-column-roles.mjs` and the shared resolver are
  committed, so the overlap is re-derivable by anybody and the number above is not a one-off.
- The comparator's request set gains a **non-ASCII search**, so this class reddens a lane run
  instead of passing on ASCII.
