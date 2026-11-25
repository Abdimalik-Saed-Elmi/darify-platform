# ADR-055 — P3 is schema-only; T-IMPORT is a phase; uniqueness goes partial on `is_deleted` and full on the cutoff

**Date:** 2026-11-24
**Status:** accepted
**Builds on:** ADR-049 (there is no production), ADR-051. **Amends:** ADR-030's setting, not its rule.

**Corrected 25 November 2026 (P7).** This ADR said *"278 relations as real foreign keys"*. **The
number is 225.** Of the **277** `@relation` attributes — the 278th occurrence of the word is prose
in a `///` comment, `schema.prisma:463` — **225 are the owning side** and carry the scalar that
becomes a `FOREIGN KEY`; the other **52 are the back-reference** on the opposite model, which
stores nothing and creates no constraint. The baseline DDL creates **240** foreign keys once this
phase's own additions are counted: 225 + 9 scope keys + 6 for the three join tables. Measured by
`scripts/schema-translate/measure.py` and `check.py --json` against
`apps/api/prisma/schema.prisma` at `darify-platform` **`b77c40f8`** (= `sukaan-api`
**`324c21cc`**); the artifacts and the per-number causes are in the Lane 2 finding
`docs/findings/LANE-2-the-mechanical-schema-translation.md` (in the `sukaan-docs` repository until the P3 `docs/` reconciliation lands; see ADR-052) §1. **The decision is unchanged —
only the count was wrong.**


**Question.** The migration brief's §2.2 calls the foreign-key import *"a free audit of five years of data"* and instructs us to count the orphans and bring the owner the list; P3.5 migrates the data with a row-count and checksum report. ADR-049 recorded that this system has no data. What does P3 actually do, and where does the real-data work live?

**Answer.** **P3 is schema-only**, and the real-data work becomes a phase of its own fired by **T-IMPORT**.

§2.2 describes the **predecessor's** database. `sukaan-api` is a squashed copy of `aksitsinc/server-skyproperty`'s tree at `14553b0` with none of its rows; ADR-049: *"no historical rows, no issued receipt numbers held by customers, no public objects in a bucket this system serves, no live process to restart."* There are no orphans, because there are no rows. P3.3 cannot run, P3.5 is "re-run `scripts/seed-demo-company.ts` against Postgres", and the brief's stop condition "an orphan list that implies data loss" can never fire.

So P3 is: translate the schema (146 models, 81 enums as native Postgres enums, 225 relations as real foreign keys, 386 indexes, `@db.ObjectId` → `cuid()` with the old hex kept in an indexed `legacy_id` that no application code ever looks up), normalise the scope column (ADR-054), build the comparison harness (ADR-057), and re-run the seed.

**T-IMPORT becomes a named phase**, carrying what ADR-049 already sorted into dormancy with that exact trigger: the orphan count, the A3 duplicate survey (D3), the counter-floor survey (D4), the gateway-overpayment survey (D5), the data remediation (D6), the anonymiser and its domain report (D7), and the Excel import engine of item Z. Keeping them in P3 would put dormant work in a phase whose gate cannot open, which is the thing ADR-049 was written to stop.

**Uniqueness, and the two different partials.** ADR-049's D1/D2 hold a dormant partial unique index keyed on `UNIQUENESS_CUTOFF`, partial *by date*, so imported historical rows with duplicate receipt numbers cannot block the live rule. D1 asked whether, on a fresh database, "the index can simply be full". **It can, and it is**: there is nothing to partition until T-IMPORT, and the cutoff partial returns with D1/D2 when it does.

The brief's partial is a different one and both now apply. Soft delete stays as it is and **ADR-030 stands** — soft-deleted rows are still included in backfills. Measured on the tip, **48 models carry `isDeleted`**, and **19 uniqueness rules on 18 of them** become partial unique indexes `WHERE is_deleted = false`: 14 `@@unique` blocks and 5 field-level `@unique`, on `Company`, `User`, `Unit`, `UnitType`, `Invoice`, `PosSale`, `Payroll`, `Employee`, `Facility`, `StaffAssignment`, `LeaseTenant`, `ExpenseCategory`, `InventoryCategory`, `PaymentMethod`, `PromoCode`, `SaleProductCategory`, `SubscriptionFeatureDefinition` and `SubscriptionPlan`. A deleted row keeps its old value and a live name becomes reusable, which removes a bug class hit twice. **One rule falls out of that and must be built with it: undelete is refused when restoring would collide with a live row**, and the refusal names the row it would collide with.

**Considered options.**
- Keeping an orphan-count step in P3 as a dry run against the demo seed was rejected: a survey whose answer is known to be zero, and "bring the owner the list" would be a gate with a predetermined verdict.
- Striking §2.2 outright was rejected: ADR-049 records every dormant item, but the brief would then say nothing about real data at all and the next reader would have to find ADR-049 to learn T-IMPORT exists.
- Keeping every uniqueness constraint full was rejected. It is behaviour-identical to Mongo today and needs no undelete rule, but it leaves unused the one enforcement Postgres offers over Mongo.
- Dropping soft delete, as the archive did with zero soft-delete columns across 170 models, was rejected: 48 models, every `isDeleted` filter, ADR-030 and §4's "nothing is deleted" would all change — a product change wearing a stack migration's clothes.

**What changed because of it.** Three relations are **arrays of ObjectId** and no foreign key can express them; they need join tables, and the count of 277 `@relation` attributes does not include them: `UtilityCompany.assignedBuildingIds`, `User.utilityCompanyIds`, `PromoCode.companyIds`.
