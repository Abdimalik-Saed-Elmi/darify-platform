# Lane 2 — the mechanical schema translation

**25 November 2026.** The 146-model MongoDB schema translated to PostgreSQL by a script, with
the DDL Prisma cannot express written beside it, a twelve-claim gate over the result, and a
plant per claim proving the gate is a measurement.

**The ref every number below was taken at.** `apps/api/prisma/schema.prisma` at
`darify-platform` `main` **`b77c40f8`**, which is `sukaan-api` `origin/phase-0/boundaries`
**`324c21cc`** — verified byte-identical to `HEAD` after this lane's work
(`git hash-object apps/api/prisma/schema.prisma` equals `git rev-parse HEAD:apps/api/prisma/schema.prisma`).
The live Mongo schema that Lane 1's gates read was not touched.

**Every count here is printed by an artifact**, not counted by hand:
`scripts/schema-translate/measure.py`, `check.py --json`, `gen_raw_ddl.py --print-counts`,
`gen_scope_doc.py`, `scripts/orphan-count/gen_orphan_manifest.py`, and `npx prisma migrate diff`.
Re-run the five commands in `scripts/schema-translate/README.md` and the artifacts come back
byte-identical: proven by `git hash-object` across two full runs.

---

## 1. The target counts against the measured counts

The targets come from `docs/findings/MIGRATION-BRIEF-measured-against-the-tip.md`, which took
them with `git show <ref>:prisma/schema.prisma | grep -c …`. **A `grep -c` counts lines, and
this schema documents itself heavily** — several of the targets count a sentence in a `///`
comment as a declaration. Where the two disagree below, the cause is named and the line is
named, so the disagreement can be settled by looking rather than by arguing.

| | target | measured at `324c21cc` | agrees? |
|---|---|---|---|
| schema lines | 5,680 | **5,680** | yes |
| models | 146 | **146** | yes |
| native enums | 81 | **81** (311 values) | yes |
| `@relation` attributes | 278 | **277** | **no — off by one** |
| …of which become a real foreign key | 278 | **225** | **no — see below** |
| `@@index` blocks | 386 | **386** | yes |
| `@@unique` blocks | 49 | **46** | **no — off by three** |
| field-level `@unique` | — | **27** | (not in the target) |
| `@db.ObjectId` | 645 | **644** | **no — off by one** |
| ObjectId **arrays** | 3 | **4** | **no — a fourth exists** |
| `Float` fields | 169 | **169** | yes |
| `Json` fields | 26 | **26** | yes |
| models carrying `isDeleted` | 48 | **48** | yes |
| uniqueness rules on those models | 19 on 18 models | **18 on 18 models** | **no — off by one** |
| models with no `companyId` field | 20 | **20** | yes |
| models reaching scope only via a parent | 8 (ADR-054) / "ten" (brief) | **8** | ADR-054 agrees; "ten" does not |

### The disagreements, each with its cause

**`@relation` is 277, not 278.** The 278th occurrence is prose:
`schema.prisma:463` — `/// The Unit this profile belongs to. No @relation (see above).`
`grep -o '@relation' | wc -l` also returns 278, because the word is genuinely in the file; it
is just not an attribute. The parser counts attributes.

**225, not 278, become foreign keys.** This is the number that matters most and the target
conflates two things. Of the 277 `@relation` attributes, **225 are the owning side** (they name
`fields:` and so carry the scalar that becomes the `FOREIGN KEY`) and **52 are the
back-reference** on the other model, which stores nothing and creates no constraint. ADR-055
and ticket 17 both say "278 relations as real foreign keys"; the honest sentence is **225 real
foreign keys from 277 relation attributes**, and the baseline DDL creates exactly 240 once this
lane's additions are counted (225 + 9 scope keys + 6 for the three join tables).

Separately, and worth saying plainly because "the foreign-key import is a free audit of five
years of data" rests on it: **most id columns are deliberately not relations and get no foreign
key.** The 644 `@db.ObjectId` attributes break down as **146** model ids, **4** arrays and
**494** non-id scalars — and of those 494, **only 224 back a declared relation; 270 do not**.
`Building.companyId` is one of them (`schema.prisma:796`: *"Opaque Company id: no declared
relation, so core depends on nothing (Q4-14, brief 6; as ADR-019 does for the audit log)"*, a
comment that recurs on six models). ADR-012, ADR-019 and ADR-020 put them there on purpose. So
the audit covers 224 of 494 id-bearing scalar columns, not all of them. §6 below says what
follows for the orphan count. (224 and not 225, because one relation is keyed on a `String`
that is not an ObjectId at all — the same one that caused the false orphans in §6.)

**`@@unique` is 46, not 49.** Three of the 49 lines are comments:
`schema.prisma:2530` (*"Not @@unique: email is optional…"*), `:4499` (*"was
@@unique([associationId, periodStart])"*) and `:5287` (*"`@@unique([companyId, buildingId,
openSlot])` therefore admits one open row per…"*). With the 27 field-level `@unique`, the schema
declares **73 uniqueness rules**, and `prisma migrate diff` creates 73 unique indexes plus the
146 for `legacy_id` — **219** in total, which is the arithmetic working.

**`@db.ObjectId` is 644, not 645.** The 645th is `schema.prisma:1633` — *"Id of that record as
an opaque string (no @db.ObjectId, no relation; ADR-012, ADR-019)."*

**There are four ObjectId arrays, not three, and the fourth is right to stay an array.**
ADR-055 names `UtilityCompany.assignedBuildingIds`, `User.utilityCompanyIds` and
`PromoCode.companyIds`. Measured, `UnitEvent.personIds` (`schema.prisma:1638`) is a fourth. It
is **not** a missing join table: the model's own documentation is the ruling — *"Links are plain
ObjectId scalars with no declared Prisma relation, so no model gains a mirror list (ADR-020)…
an event never references a module table and reads correctly with that module switched off
(ADR-012)"*. **Reading taken:** it stays a scalar array, `text[]` on PostgreSQL, with no join
table and no foreign key, because a join table would give it exactly the mirror list ADR-020
forbids. The three ADR-055 names become join tables; the fourth does not. The translator's
`KEEP_SCALAR_ARRAY` holds that decision with the citation, and `gen_orphan_manifest.py` refuses
to run if a fifth array ever appears, rather than guessing.

**18 uniqueness rules on soft-delete models, not 19.** ADR-055 says *"19 uniqueness rules on 18
of them … 14 `@@unique` blocks and 5 field-level `@unique`"*. Measured: **13 `@@unique` blocks
and 5 field-level `@unique` = 18 rules on 18 distinct models**, and the 18 models are exactly
the 18 ADR-055 lists by name. Every one of the 18 is in the raw DDL; there is no 19th to find,
and if there were, the gate would say so (`check.py` claim 10 derives the rule list from the
schema, and the plant proving it is in §5).

**"The ten parent-only models" is 8.** The lane note and the migration brief's P5 both say ten.
`MIGRATION-BRIEF-measured-against-the-tip.md` §"The three classes hidden inside 'the ten models
with no `companyId`'" already took that apart and ADR-054 ruled on it. Re-measured here, the 20
models with no `companyId` field are: **3** carrying the scope as `parentCompanyId`, **8**
reaching it only through a parent, **7** genuinely global, `Company` itself, and
`BooksRepostGuard`. 3 + 8 + 7 + 1 + 1 = 20. §4 says what each got.

---

## 2. What was produced

| artifact | lines | what |
|---|---|---|
| `apps/api/prisma/schema.postgres.prisma` | 6,070 | the translation: 149 models, 82 enums |
| `apps/api/prisma/migrations-postgres/0001_prisma_baseline.sql` | 5,971 | what `prisma migrate diff --from-empty` generates from it, offline |
| `apps/api/prisma/migrations-postgres/0002_raw_ddl_prisma_cannot_express.sql` | 230 | the constraints Prisma's schema language cannot state |
| `apps/api/prisma/postgres-company-scope.{md,json}` | — | the scope classification, derived from the schema |

**`npx prisma validate --schema prisma/schema.postgres.prisma` → `The schema at
prisma\schema.postgres.prisma is valid`, exit code **0**.** (`DATABASE_URL_POSTGRES` must be set
for the `env()` to resolve; without it Prisma exits 1 on the environment variable, not on the
schema.) `npx prisma format` runs as the translator's last step, so the file on disk is the one
Prisma itself would write.

From `0001_prisma_baseline.sql`, which is the only honest place to count what the database gets:

- **82 `CREATE TYPE`** — every one of the 81 enums becomes a native PostgreSQL enum, plus the
  one new enum (§4).
- **149 `CREATE TABLE`** — the 146 models plus the 3 join tables.
- **240 `FOREIGN KEY`** constraints — 225 translated + 9 scope keys + 6 for the join tables.
- **389 `CREATE INDEX`** — the 386 `@@index` blocks plus one per join table.
- **219 `CREATE UNIQUE INDEX`** — 46 + 27 declared, plus 146 for `legacy_id`.

### The translation rules, and the readings taken where no ADR covered it

Mechanical, one rule each, every rule in `translate.py` beside the ruling that put it there:

- `id String @id @default(auto()) @map("_id") @db.ObjectId` → `id String @id @default(cuid())`.
  **`BooksRepostGuard` and `UnitLettingGuard` keep an id with no default**, because their id
  *is* another row's id by design (*"One document per Company, its `_id` the Company's id"*);
  giving them `cuid()` would have broken the mechanism they exist to provide.
- **`legacyId String? @unique @map("legacy_id")` on all 146** models — nullable, unique and
  therefore indexed. **Reading taken:** `@unique` rather than a plain index, because an
  ObjectId was unique within its collection and the index that says so should say it. The
  `legacy_id` unique index is deliberately **not** made partial on `is_deleted`, unlike the 18
  in §3, because an ObjectId was unique whether or not the row was soft-deleted and ADR-030
  keeps deleted rows in the backfills.
- `@db.ObjectId` and `@map("_id")` struck everywhere; **0 survive** (gate claim 4).
- **Physical names are `snake_case`**, with `@map` on every column and `@@map` on every table.
  **Reading taken:** ADR-054 writes `company_id`, ADR-055 writes `legacy_id` and ticket 20
  writes `is_deleted`, so the three rulings that name a PostgreSQL column all name it in
  `snake_case`; the translator applies that to all of them rather than leaving the schema in two
  conventions. The 52 existing `@@map` values (`pm_rental_profiles`, `core_unit_events`, …) are
  kept exactly, so ADR-021's "no collection rename" is not quietly undone by a rename of its
  PostgreSQL table. Measured: **0 column-name collisions and 0 table-name collisions** after
  the conversion. One cosmetic consequence, recorded rather than hidden:
  `CompanyWhatsAppSettings` becomes `company_whats_app_settings`, because the rule is mechanical.
  Also `User` becomes the table `user`, which is a reserved word in PostgreSQL — Prisma quotes
  every identifier, and the raw DDL in `0002` quotes every identifier, so this is safe, but any
  hand-written SQL must quote it.
- **Referential actions:** Prisma's defaults, except where the Mongo schema already stated one
  (`onDelete: Cascade` on `PayrollLine.payroll`, `SalaryStructureAllowance`,
  `SalaryStructureDeduction`), which is carried across unchanged. **Reading taken:** no ADR
  rules on `onDelete`, and inventing a policy here would change behaviour in the one phase whose
  whole purpose (ADR-056) is to change nothing but the database.
- **Money is untouched.** All **169** `Float` fields are still `Float` — `double precision` on
  PostgreSQL — which is ADR-056's deliberate choice so that the Mongo-against-PostgreSQL
  comparison proves the database swap with behaviour literally unchanged. Ticket 34 expands the
  minor-unit columns beside them; ticket 39 drops the floats. **No field was re-judged**:
  `MONEY-VERDICTS.md`'s `verdicts.json` is read only to assert that the 169 in the schema and
  the 169 in the list are the same 169, and the gate blocks on any difference in either
  direction.

### Three join tables (ticket 18)

| was | join model | table | foreign keys |
|---|---|---|---|
| `UtilityCompany.assignedBuildingIds` | `UtilityCompanyBuilding` | `utility_company_building` | → `utility_company`, → `building` |
| `User.utilityCompanyIds` | `UserUtilityCompany` | `user_utility_company` | → `user`, → `utility_company` |
| `PromoCode.companyIds` | `PromoCodeCompany` | `promo_code_company` | → `promo_code`, → `company` |

Each has a composite primary key over the two ids, a `@@index` on the second, `onDelete:
Cascade` both ways, and **no ordinal column**. **Reading taken:** the arrays were read and
written as sets — `new Set<string>(user.utilityCompanyIds ?? [])`,
`utility-company.helpers.ts:129` and `:161`, `UtilityCompanyController.ts:329` and `:360` — so
array order was never observable and a `position` column would invent a guarantee the Mongo
schema never gave. Ticket 18's *"the arrays are gone from the schema, not left beside the
tables"* is gate claim 11, and the plant for it puts an array back.

### Four polymorphic CHECK constraints, and two more (ADR-056)

The four are taken from `MONEY-VERDICTS.md`'s `SPLIT` verdict, not from a list retyped here;
`gen_raw_ddl.py` exits 2 if the verdict list and the translator disagree about which four.

| field | discriminator | constraint name in `0002` |
|---|---|---|
| `UnitFeeSettings.serviceFeeValue` | `serviceFeeType` `FeeAmountType` | `unit_fee_settings_service_fee_value_agrees_with_service_fee_typ` |
| `PromoCode.discountValue` | `discountType` `PromoDiscountType` | `promo_code_discount_value_agrees_with_discount_type` |
| `FinancialPayment.discountValue` | `discountType` `DiscountType` | `financial_payment_discount_value_agrees_with_discount_type` |
| `Lease.discountAmount` | `discountType` — was an unconstrained `String?` | `lease_discount_amount_agrees_with_discount_type` |

Plus two the same amendment asks for:
`company_override_kind_agrees_with_value` (ADR-056 amendment 4: *"the model held up as the
two-column pattern to copy carries the same flaw"*) and
`books_repost_guards_id_is_its_company` (§4). **Six CHECK constraints in total.**

**ADR-056 amendment 4's two unconstrained discriminators both get a real enum:**

- `Lease.discountType` `String?` → **`DiscountType?`**. **Reading taken:** reuse the enum the
  sibling payment model already uses for the same three states (`NONE | FIXED | PERCENTAGE`,
  and `FinancialValidation.ts:270` is `z.enum(["NONE","FIXED","PERCENTAGE"])`) rather than
  invent a fourth spelling. `LeaseValidation.ts:67` admits any trimmed string today, and there
  are no rows to migrate (ADR-049).
- `CompanyOverride.kind` `String` → **`CompanyOverrideKind`**, a new enum whose three values
  keep their stored lower-case spelling with `@map`:
  `DISCOUNT_AMOUNT @map("discount_amount")` and so on.
  `OverrideValidation.ts:10` is the authority on the three values. This is the 82nd enum.

**Reading taken on the bounds.** Money is still floating in this phase, so each CHECK
constrains the one column against its discriminator rather than a pair of minor-unit columns:
`PERCENTAGE` → `0 ≤ value ≤ 100`, `FIXED` → `value ≥ 0`, `NONE` (and, for `Lease`, a null
discriminator) → the column is null or zero. The `0..100` upper bound is a reading, not a
ruling — it is the only bound the code already enforces
(`company-override.service.test.ts:96` refuses `percent: 120` with `BAD_VALUE`, `:95` refuses
`amount: 0`). Ticket 34 replaces each of these CHECKs when the `…BasisPoints` /
`…AmountMinor` pair lands.

---

## 3. Partial unique indexes, and what `0002` holds

`0002_raw_ddl_prisma_cannot_express.sql` is **230 lines** and is **not run** — ADR-055 makes P3
schema-only and the import is T-IMPORT. It holds:

1. **6 CHECK constraints** (above).
2. **18 partial unique indexes** `WHERE "is_deleted" = false`, one per uniqueness rule on the
   48 soft-delete models, each as a `DROP INDEX` of the full index `0001` creates followed by a
   `CREATE UNIQUE INDEX … _live_key`. The index names are **read out of `0001`**, not derived
   from Prisma's truncation rule, so every `DROP INDEX` names an index that really exists.
3. **The cutoff index, as a written note and nothing more.** ADR-055 answered D1: on a fresh
   database it is full, and the partial-by-date form returns at T-IMPORT keyed on
   `UNIQUENESS_CUTOFF`. The note is the record that it is owed.
4. **4 `UNIQUE (id, company_id)` + 8 composite foreign keys** (§4).
5. **1 CHECK** for `BooksRepostGuard` (§4).
6. **A note on `legacy_id`**, pointing at ticket 17's check.

**The deliberate drift, stated rather than hidden.** Prisma cannot express a partial index, so
the 18 uniqueness rules **stay declared** in `schema.postgres.prisma` and `0002` replaces each
full index with the partial one. The declaration stays because the generated client keeps its
compound `findUnique` selectors, which ADR-018's frozen responses are read through; the cost is
that `prisma migrate dev` will want to re-add the full index. That is ticket 20's to carry
forward and it is written at the top of §2 of `0002`. The alternative — striking the 18 from
the schema — was rejected because it changes the client's shape in the phase that is supposed
to change nothing but the database.

**Ticket 20's undelete refusal is not here.** Ticket 20 owns it, it is application behaviour
rather than DDL, and its own acceptance criterion requires a red test before it is built.

---

## 4. How `company_id` landed

`postgres-company-scope.md` is the file a person can read, generated from the schema so that no
hand-written list has to agree with it — which is the requirement ADR-054 states in so many
words. The arithmetic closes: **1 + 126 + 3 + 8 + 1 + 3 + 7 = 149**.

| class | models |
|---|---|
| the scope root itself (`Company`) | 1 |
| scoped, `companyId` already present | 126 |
| **scoped, renamed from `parentCompanyId`** | **3** |
| **scoped, column added beside a parent link** | **8** |
| **scoped, the scope IS the primary key** | **1** |
| join tables | 3 |
| genuinely global, exempt, with a written reason each | 7 |
| **unclassified — must be zero** | **0** |

**The 3 renamed.** `UtilityCompany`, `UtilityCustomer`, `UtilityBill`: the Prisma field is now
`companyId`, the column `company_id`, and the relation field keeps its old name
(`parentCompany`) so the meaning is not lost. `check.py` fails if a `parentCompanyId` survives
anywhere, and the plant for it puts one back.

**The 8 that reached scope only through a parent.** `UtilityCompanySmsSettings`,
`UtilityCompanyWhatsAppSettings`, `UtilityCompanyIntegrationSettings`,
`UtilityCompanyPdfSettings` (ADR-054 says "WaafiPaySettings"; measured, the fourth is
`IntegrationSettings` — there is no `UtilityCompanyWaafiPaySettings` on the tip),
`LeaseTenant`, `PayrollLine`, `SalaryStructureAllowance`, `SalaryStructureDeduction`. Each gains
`companyId` with a **real foreign key to `company(id)` declared in the schema**, and the
agreement with its parent is a **composite foreign key** in `0002`:

```
ALTER TABLE "lease_tenant" ADD CONSTRAINT "lease_tenant_scope_agrees_with_lease"
  FOREIGN KEY ("lease_id", "company_id") REFERENCES "lease" ("id", "company_id");
```

with `UNIQUE ("id", "company_id")` added to the four parents (`lease`, `payroll`,
`salary_structure`, `utility_company`) for it to point at. Ticket 19 allows a composite key
**or** a trigger; the key was taken because it needs no procedural code and cannot be switched
off. **Reading taken:** the composite key is raw DDL rather than a Prisma composite relation,
because restating the relation as `fields: [leaseId, companyId]` would change the existing
relation's arity and the client's shape, which §2's rule says not to do in this phase.

**`BooksRepostGuard`: ticket 19's last criterion, answered. SCOPED.** Its own documentation is
the reason — *"One document per Company, its `_id` the Company's id"*. `id` keeps its name and
meaning so no call site changes; `company_id` is added beside it with a real foreign key so the
guard's model list stays derivable from the schema with no special case, and
`CHECK ("id" = "company_id")` in `0002` refuses a row where the two disagree. `UnitLettingGuard`
is the same shape keyed on a Unit and already carried `companyId`, so it needed nothing.

**The 7 globals** are listed with a written reason each in `postgres-company-scope.md`, as
ADR-054 requires: `PlatformEmailTemplate`, `PlatformIntegrationSettings`, `PromoCode`,
`SubscriptionFeatureDefinition`, `SubscriptionPlan`, `SubscriptionPlanFeature`,
`SubscriptionPlanVersion`. `PromoCode`'s restriction to particular Companies is now the
`promo_code_company` join table, which is a link and not a scope.

---

## 5. The gate, and the plant that proves it is one

A completeness claim is a measurement, so each claim is a sweep that can fail.
`check.py --json` makes **twelve** claims and **all twelve hold**, exit code **0**.
`prove-check.py` then plants an (N+1)th thing **on the side the claim's sentence is about**,
on a throwaway copy of the artifacts, and asserts the gate reddens **both ways the verdict can
be read — the exit code and the `ok` field of the JSON reporter**. A control run on unmutated
copies passes first, so a gate that always reddened would not score.

**Result: control passed; 12 of 12 plants caught, each by exit code and by the JSON reporter;
`prove-check.py` exit code 0.**

| claim | the plant | what the gate said |
|---|---|---|
| every model translated | a **147th** model on the Mongo schema | `model missing from the translation: PlantedModel147` |
| every enum a native enum | an **82nd** enum and a **312th** enum value | `enum value missing: UtilityType.PLANTED_VALUE` |
| every id `cuid()` + indexed `legacy_id` | one `legacy_id` left unindexed | `Company.legacyId is not indexed (@unique)` |
| no MongoDB construct survives | a surviving `@db.ObjectId` | `…schema.postgres.prisma:39: @db.ObjectId survived` |
| every owning relation is a real FK | one `FOREIGN KEY` deleted from `0001` | `table "lease_tenant" declares 3 owning relation(s) but the baseline DDL creates 2` |
| every index survives | a **387th** `@@index` | `index lost in translation: UnitEvent @@index([module, sourceRef])` |
| no `Float` outside the 169 | a **170th** `Float` | `Float outside MONEY-VERDICTS.md's 169 -- this BLOCKS: BooksRepostGuard.plantedMoney` |
| one scope column under one name | `parentCompanyId` put back | `UtilityCompany still carries parentCompanyId (ADR-054)` |
| the four polymorphic CHECKs | one CHECK deleted from `0002` | `PromoCode.discountValue: no CHECK constraint in the raw DDL` |
| every soft-delete rule goes partial | one partial index deleted from `0002` | `Invoice @@unique([companyId, invoiceNumber]): no partial unique index over live rows` |
| the three arrays became join tables | an array put back beside its join table | `UtilityCompany.assignedBuildingIds is still a scalar array of ids` |
| a denormalised `company_id` cannot disagree | the composite key deleted from `0002` | `LeaseTenant: no composite foreign key making company_id agree with Lease` |

The `Float` plant is the one with teeth beyond this lane: it is the stop condition the lane
brief names, and it fires. `MONEY-VERDICTS.md` has its own prover
(`scripts/money-verdicts/prove-check.py`) planting on the schema side; this one plants on the
translation side, so both directions of the money gate are now proved.

---

## 6. The orphan deliverable, and the count that *was* possible

The lane brief said: do not fabricate a count, do not quietly drop the deliverable, deliver the
script and the derived relation list, and **state which of the two happened**.

**What happened: a real count was taken, and it is not the one T-IMPORT needs.** Both halves of
that sentence matter.

### The script and the derived list

- `scripts/orphan-count/gen_orphan_manifest.py` → `relations.json`, derived from
  `schema.prisma`, never hand-written. **228 relations would be checked: 225 owning-side
  `@relation` fields plus the 3 ObjectId arrays that become join tables.** It also emits the
  **146 collections** with their PostgreSQL table names, and it **refuses to run** if a fifth
  ObjectId array ever appears rather than guessing its target.
- **271 fields are listed as not checkable, with the reason** — the opaque `@db.ObjectId`
  scalars that ADR-012, ADR-019 and ADR-020 keep as non-relations, plus
  `UnitEvent.personIds`. They get no foreign key, so an orphan among them cannot block an
  import; and the schema does not name the collection they point at, so the script will not
  guess. They are counted so that "the foreign keys were audited" can never be read as "every
  id was".
- `scripts/orphan-count/count-orphans.mjs` → **one aggregation per relation**, left-joining the
  parent on the field the manifest names and counting the children that matched nothing. Verdict
  is the exit code: 0 clean, 1 orphans found, 2 a check could not run. `--dry-run` prints the
  plan with no database.

### What was measured, and on what

X1 is confirmed on the point that matters: **there is no Sukaan production database.** No
`DATABASE_URL`, no deployment, no environment. But there **is** a local `mongod` on
`127.0.0.1:27017` holding `sukaan_b23_test` — **the Sukaan schema, with rows**: its collection
names are this schema's (`pm_rental_profiles`, `core_unit_events`, `books_repost_guards`,
`pm_management_mandates`, …), it holds **one Company, "Hamar Homes"**, and 33 Leases. It is a
seeded test database, not production.

So the script was run against it, and these are its real numbers, copied from
`docs/findings/LANE-2-orphan-report-sukaan_b23_test.json`:

| | |
|---|---|
| relations checked | **228** |
| references considered | **7,707** |
| **orphans** | **0** |
| relations with orphans | **0** |
| relations where there was nothing to check at all | **71** |
| errors | **0** |
| exit code | **0** |
| collections counted | **146**, holding **3,921** documents, **61** of them empty |

**The honest reading.** 0 orphans across 7,707 references in the Sukaan schema is a real result
and it is evidence the script works, but it is **not the T-IMPORT answer**: this database was
created by a seed, so its referential integrity is the seed's, not five years of a client's.
And 71 of the 228 relations had no references at all, so they are clean only vacuously — which
is why the report records `references_considered` per relation beside the orphan count. The
count T-IMPORT needs is the same script, run by whoever deploys, against the database being
imported.

**One thing found by running it, which a dry run would have hidden.** The first real run
reported **45 orphans** on `SubscriptionPlanFeature.feature`. They were false: **1 of the 225
foreign keys references a parent field that is not `_id`** —
`SubscriptionPlanFeature.featureKey → SubscriptionFeatureDefinition.featureKey` — and the
pipeline had `foreignField: "_id"` hard-coded. The join field is now read from the manifest and
the script throws if a manifest entry lacks one. A dry run would have passed.

**One measured aside for Lane 3 and the owner, offered and not acted on.** X1 says *"the local
copy of `property_management_database` holds … **no `Lease` collection at all**"*. That is true
of that database — but a **different** local database, `skyproperty`, does hold a `Lease`
collection: 4 rows, statuses `ACTIVE`, `EXPIRED`, `EXPIRED`, `ACTIVE`. **0 `RENEWED`.** So X1's
conclusion stands and its evidence can be strengthened; the `RENEWED` count on the only local
Lease collection that exists is zero. `sukaan_b23_test`'s 33 Leases are all `ACTIVE`, also 0
`RENEWED`.

---

## 7. `legacy_id`: the ruling asked for, and the gap it leaves

Recorded in `docs/plans/migration/17-translate-the-schema.md`, in full, with the criterion it
adds. In one line: **option 1 — the A/B route comparator is declared harness and ticket 17's
check names the exemption in a list a person can read, each entry with a written reason.**
Option 2 (emitting the id mapping as an artifact) was rejected for the reason the question
itself names: it would make a second copy of the id correspondence with nothing that reddens
when the two disagree. The column stays the single source, and the exemption is a list of
*paths*, not of ids.

**The criterion added to ticket 17**, because it falls out of `legacy_id` being nullable:
a `NULL` `legacy_id` on a migrated row is a defect, and a **count** proves it — after the
import, `count(*) WHERE legacy_id IS NOT NULL` on each table must equal the document count its
collection held, taken at the import's ref. `count-orphans.mjs` now emits that baseline
(`legacy_id_baseline.per_collection`, 146 collections) in the same run as the orphan count, so
both numbers describe the same instant of the same database.

**The named gap.** The check is an aggregate on purpose: a `NULL` on a migrated row and a `NULL`
on a row created after the import are **not distinguishable per row** without a marker saying
which rows the import created. P3 runs no import (ADR-055), so there is no import report here to
carry one. **T-IMPORT owns the per-row marker**; until it exists the aggregate is the whole of
the guarantee, and this paragraph and ticket 17 are the record that the per-row case is open
rather than covered.

---

## 8. Files

Created in `sukaan-docs` (this repository):

- `scripts/schema-translate/prisma_schema.py`, `measure.py`, `translate.py`, `gen_raw_ddl.py`,
  `gen_scope_doc.py`, `check.py`, `prove-check.py`, `README.md`
- `scripts/orphan-count/gen_orphan_manifest.py`, `relations.json`, `count-orphans.mjs`
- `docs/findings/LANE-2-the-mechanical-schema-translation.md` (this file)
- `docs/findings/LANE-2-orphan-report-sukaan_b23_test.json`

Changed in `sukaan-docs`:

- `docs/plans/migration/17-translate-the-schema.md` — the `legacy_id` ruling and one criterion

Created in `darify-platform` (**not committed, as instructed**; `apps/api/prisma/schema.prisma`
is byte-identical to `HEAD`):

- `apps/api/prisma/schema.postgres.prisma`
- `apps/api/prisma/migrations-postgres/0001_prisma_baseline.sql`
- `apps/api/prisma/migrations-postgres/0002_raw_ddl_prisma_cannot_express.sql`
- `apps/api/prisma/postgres-company-scope.md`, `postgres-company-scope.json`

Nothing was pushed. No SQL was executed against any database. The only database touched was the
local `mongod`, read-only, by `count-orphans.mjs`.
