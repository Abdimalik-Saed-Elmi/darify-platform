# Ticket 64, option C — the mechanism built, its three conditions proven, and the three suppliers holds released

The owner ruled **option C** on 5 December: byte order for the sort, a collation-independent search,
with the fold **measured against MongoDB**. **This PR is step 3 — the build — and steps 4 and 5.**

**It carries steps 1 and 2 as well, and nothing of option C is on main yet.** This branch is cut
from `fix/64-text-collation-c` (never merged), so the diff against `main` includes the split and the
fold — `0003` narrowed by a measurement the generator runs, `src/lib/case-fold.ts` at **0
divergences from a real mongod over 397 BMP pairs**, and the sweeps. Those were proven in the
previous round and are **not re-proven here**; the review that matters is of step 3 onward. PR #61
is that previous round and is superseded by this one.

`gh pr create --base main`. **Do not merge.** GitHub Actions cannot start a job on this account
(billing), so every verdict below is a local exit code or a JSON reporter, committed.

---

## What this ticket fixes, and what it leaves

Said first, because a release that overstates itself is the failure `scripts/held-routes.json`
exists to prevent.

| band | columns | what they get | state |
|---|---|---|---|
| **comparison-only** | **48** | `COLLATE "C"` in `0003` | **fixed** (order) |
| **the overlap** | **16** | `COLLATE "C"` in `0003` **and** a generated folded companion in `0004` | **fixed** (order **and** search) |
| **by-name-only** | **9** | nothing, on purpose | **left** — latent, **ticket 85** |

The 16: `audit_log.user_name`, `building.name`, `facility.name`, `inventory_category.name`,
`inventory_item.name`, `invoice.invoice_number`, `owner_invoice.invoice_number`,
`payment_method.name`, `sale_product.name`, `sale_product_category.name`, `supplier.name`,
`unit.unit_number`, `unit_type.name`, `user.name`, `utility_company.name`,
`utility_customer.house_no`.

The 9 left: `account.name`, `allowance.name`, `assoc_associations.name`, `company.name`,
`core_persons.name`, `deduction.name`, `designation.name`, `expense_category.name`,
`subscription_plan.name` — compared, but bearing the field *name* of an insensitive search whose
model the resolver could not pin, so `"C"` might break a search nobody can see.
**6 of those 9 are read by COVERED routes** (`account.name`, `allowance.name`, `company.name`,
`deduction.name`, `designation.name`, `expense_category.name`;
`option-c/by-name-band-routes.json`, exit 1), **none on a paged read**, so the exposure is **ORDER
and not membership**. It is **not a regression this branch introduces**: on main no text column
collates `"C"`, so those six already diverge from MongoDB today wherever a discriminating value
exists, undeclared — this ticket's sweep is simply the first thing to count them. None is a
Supplier column and none is read by the three routes released here. The band is **ticket 85's**,
taken separately; ticket 80's resolver work is the better fix. **This ticket has not fixed the
whole class and does not claim to.**

---

## 1. The mechanism, built as validated

- **`0004_text_search_folded_companions.sql`** — `sukaan_case_fold` (MongoDB's `$options: "i"`,
  which is Unicode **simple case folding**, computed in SQL) and, for each of the 16,
  `ALTER TABLE t ADD COLUMN c_folded text COLLATE "C" GENERATED ALWAYS AS (sukaan_case_fold(c)) STORED`.
- **`0003` grows 48 → 64**: the 16 move in **now, and not before**. PostgreSQL enforces the order —
  `cannot alter type of a column used by a generated column` — so 0003's `ALTER` must precede
  0004's `ADD COLUMN`, and any later re-collation of one of the 16 must **drop its companion first**.
- **Both files come from one generator** (`gen-text-collation-ddl.mjs`), which **runs**
  `measure-text-column-roles.mjs` as a child process and exits **2** if it cannot answer, so the DDL
  cannot drift from the measurement. `--check` covers both files.
- **The search rewrite is ONE seam and ZERO call sites.** `src/lib/postgres-translated-fields.ts`
  turns `{ field: { contains: s, mode: "insensitive" } }` into
  `{ fieldFolded: { contains: caseFold(s) } }` on the PostgreSQL arm only. The companion set is a
  **DMMF diff, not a list** — a field named `<field>Folded` beside `<field>` — and the generator
  refuses (exit 2) if the schema lacks a companion field, so the two cannot drift in either
  direction. An insensitive operator it cannot fold **refuses** rather than leaving an `ILIKE` on a
  `"C"` column. `orderBy` is untouched and still reads the source column, which is why that column
  is `"C"`. **MongoDB's documents gain nothing; no write path, loader or backfill changes.**

**On the real container** (PostgreSQL 16.16, `sukaan-pg`, a database created and baselined per run):

| what | verdict |
|---|---|
| raw DDL 0002+0003+0004, 133 statements | **PASS**, 0 failed, **exit 0** |
| read-back: text **and** `COLLATE "C"` | **64 of 64** |
| read-back: companions STORED-generated, text, over a `"C"` source | **16 of 16** |
| the **committed** 0004's fold vs `src/lib/case-fold.ts`, over the measurement's own 397 pairs | **0 differing of 794 strings**, function `IMMUTABLE`, **exit 0** |

That last one is **not** a re-measurement of the fold against MongoDB — that was already done. It
checks the **transcription**, because a hand-copied SQL expression is exactly the thing that is
wrong in one character. Both new checks are shown able to fail:
`read-back-reddened-both-ways.txt` reddens three ways (generated-ness dropped, column dropped,
source off `"C"`) and greens again, and re-demonstrates PostgreSQL's own refusal of the
re-collation; `fold-prover-reddened-both-ways.txt` reddens with the rejected `lower()` candidate
(**FAIL**, 5 of 794) and with a `VOLATILE` function (**CANNOT ANSWER, exit 2** — never reported
as 1).

## 2. Condition (a) — hidden by the ADR-018 omit, proven on a frozen response

Nobody wrote a list. `translation-added-omit.ts` is a **DMMF diff**, so the 16 were hidden the
moment the PostgreSQL client was regenerated — its pinned count moved **155 → 171** and the 16 are
now asserted **by name**. `translation-added-omit.test.ts`: **15 tests, exit 0**.

And on the response the comparator actually judged: across **all 260 dumped bodies** of lane run 2
there are **zero** occurrences of `Folded` or `_folded`, and the PostgreSQL supplier row's key set
is MongoDB's key set exactly (`condition-a-frozen-response-has-no-companion.txt`).

## 3. Condition (b) — the write refusal, demonstrated

`prove-folded-companion-refuses-writes.mjs`, **exit 0**. Four attempted writes, each with its
PostgreSQL error (SQLSTATE **428C9**):

| attempt | PostgreSQL's answer |
|---|---|
| raw `INSERT` naming `name_folded` | `cannot insert a non-DEFAULT value into column "name_folded"` |
| raw `UPDATE SET "name_folded" = …` | `column "name_folded" can only be updated to DEFAULT` |
| `prisma.supplier.create({ data: { nameFolded } })` | the same 428C9 error, through Prisma |
| `prisma.supplier.update({ data: { nameFolded } })` | the same 428C9 error, through Prisma |

…plus **the converse, without which four refusals prove nothing** (a database that refused
everything would pass): a write that does **not** name the column is accepted, and Prisma SELECTs
the fold the database computed. So "Prisma may SELECT but must never INSERT" is a demonstrated
property.

**The omit deliberately does NOT strip the field from writes.** A Prisma global `omit` cannot — its
own header says so — and stripping it would turn a loud error into a wrong answer nobody sees. The
guard is the database.

## 4. Condition (c) — recorded where the writers will look

Ticket 64's plan carries a new amendment headed **"PHASE 2 WRITERS, THIS IS THE PART THAT CONCERNS
YOU"**, quoting both errors verbatim with their SQLSTATE and the evidence path. The same warning is
in **all 16 fields' `///` doc comments** in `schema.postgres.prisma`, so it is in the type a writer
autocompletes against. The fields are declared **optional** so nothing is forced to mention one.

---

## 5. The regression test — and a premise of mine that was wrong

**The brief I worked from says the lane "currently FAILS from nothing with 3 undeclared differences
including `/data/length`". It does not, and that is the most useful thing in this PR.** The
committed FAIL (`review-pr61/lane-sees-the-class/`, exit 1) was taken at `f3d73b0b`, when 0003
collated **every** text column. `91795214` then narrowed 0003 to 48 and put `supplier.name` back on
`en_US.utf8`, whose ctype folds non-ASCII **exactly as MongoDB's `i` does on the measured pairs**.
So the lane's non-ASCII comparison was already **GREEN** on `fix/64-text-collation-c`, and a green
run of mine would have proved nothing on its own. This is an instance of **ticket 83's class** (a
dead evidence citation) and is recorded against the ticket as such.

Measured, three states of one column on one database (`three-states-of-the-same-column.txt`):

| state | rows found for the needle `öm` | order |
|---|---|---|
| `en_US.utf8` — the handover branch | **1** (agrees) | **wrong**: `BECO` after `Bakaara`; the invoice pair inverts |
| `COLLATE "C"` alone | **0** — the 3-undeclared failure | right |
| `"C"` + the generated companion — **this PR** | **1** | right |

So the red arm is **manufactured**, by `scripts/m2/plant-fold-rewrite-off.mjs`: it turns off the one
seam, leaving `mode: "insensitive"` on a `"C"` column — the exact state the 16 would be in if 0003
took them and 0004 did not land.

| run | from nothing, planted | verdict |
|---|---|---|
| **red** (seam planted off) | yes | **RETAKE exit 1**, comparator exit 1 + report FAIL, **3 undeclared**, `/data/length` **1 vs 0** |
| **run1** | yes | **RETAKE exit 0**, both comparator runs PASS/exit 0, 130 comparisons, **0 differences** |
| **run2** | yes | **RETAKE exit 0**, same, plus stability / drift / money-tables clean |

The red run's own raw DDL was still right (64 of 64, 16 of 16), so the failure is the rewrite's
absence and nothing else. **The non-ASCII request agrees at ONE row, not at zero**: run2's dumped
bodies show both arms returning the single capital-diaeresis supplier for a lower-case needle. The
**ASCII control** (`?search=water`) passes in every run. The seam was restored and the restore
**checked**: `git hash-object` of the working tree equals `git rev-parse HEAD:<file>`, and
`git status` says nothing on that path.

**The `take: 1` ordering proof still holds**, re-run on a database carrying 0004
(`invoice-number-page-boundary-rerun.json`, **exit 0**, all six checks): the locale arm orders
`INV25-0001` / `INV-25-0002` oppositely to MongoDB and returns a **different invoice carrying
different MONEY** at the cut; `"C"` removes both. That re-run is itself the mechanism's documented
consequence in action — the prover had to **drop the companion** before it could re-collate the
column, and add it back from the committed 0004's own statement after.

## 6. The architecture gate caught my own import, and it was right

`postgres-translated-fields.ts` is **kernel**; `case-fold.ts` fell to the `src/lib/**` catch-all,
which is **platform**; kernel may read nothing. Fixed **in the map, not the allowlist**, because
`code-area-map.ts` says so itself: *"an undeclared kernel file is a map gap, not a tolerated
violation."* `case-fold.ts` is kernel by the same test as `db-provider.ts` — machinery with no
business meaning, no model, no import of its own. Architecture tests: **93 passed, exit 0**.
The lane evidence is unaffected **by blob identity**: the fix touches only `code-area-map.ts`, and
`postgres-translated-fields.ts` is the same blob at the commit run1/run2 ran and at HEAD.

## 7. The gate — 448 → 451, +3, all three hold releases

Both figures from a **fresh single-branch clone**, because `coverage-across-refs.mjs` walks **both**
`refs/heads` **and** `refs/remotes/origin`, so deleting a local branch changes nothing while it is
pushed. `core.longpaths` set **before** the first run.

| | main alone | this branch alone |
|---|---|---|
| routes in any committed report | 452 | 452 |
| answering identically | 443 | 443 |
| owner-ruled counted | 9 of 9 | 9 of 9 |
| **held on fix tickets** | **4 of 4** | **1 of 1** |
| **COVERED** | **448** | **451** |

**Every other figure is identical.** This branch adds no route to the corpus and removes none: it
releases three routes that were **already answering identically** but were held out because their
ORDER still differed. Verified from the gate's **own emitted set** (`--covered-routes`) rather than
by subtraction — all three are in `coveredRoutes` and in `answeringIdentically`, and `heldOut` is
the single ticket-77 route.

Released, in the same change as their deletion proof, per `held-routes.json`'s own rule:
`/api/v1/admin/supplier-accounts`, `/api/v1/admin/suppliers`, `/api/v1/manager/suppliers`.
One hold remains: `/api/v1/admin/reports/occupancy-vacancy` on ticket 77.

## 8. Gates, and what did not run

| gate | verdict |
|---|---|
| `tsc --noEmit` (apps/api) | **exit 0** |
| `suite-shards --no-mongo` | **PASS, exit 0** — 329 files, 3555 tests, every shard green in both channels |
| architecture / architecture-negative / unmapped-files | **93 passed, exit 0** |
| `gen-text-collation-ddl.mjs --check` (both files) | **exit 0** |
| route-claims, no-cached-gates, no-skipped-gates, no-dist-tests, psql-stops-on-error | **exit 0** each |

**Said plainly: the suite ran with `--no-mongo`, so 28 mongo suites ran nothing and are excused by
the declaration** (`suite-shards-verdict-no-mongo.json`, `noMongo: true`,
`wholeSuiteTested: false`). They need a mongod with their own env switch. What stands in their place
here is stronger for this change: **three full lane boots** against a real mongod and a real
PostgreSQL, which is what proves a harness or lane edit — `tsc` never does.

All resources cleaned with their own proof (`cleanup-with-its-proof.txt`): dbpaths deleted and
confirmed absent, `t64c_*` databases dropped and **counted back at 0 by the server**, both mongods
stopped. The shared fixture `sukaan_b23_test` was **read and never written** — 146 collections,
`Supplier` holding its natural 5 — and the plant refuses it outright (ticket 84).

**Evidence:** `docs/docs/findings/M2-text-collation-1203/option-c/step3/`
