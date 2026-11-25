# 17 — Translate the schema to PostgreSQL

**What to build:** The same 146 models, in PostgreSQL, with the guarantees Mongo never gave: 81 enums as native enums, 225 relations as real foreign keys, 386 indexes as real indexes, and every ObjectId replaced by a generated id with the old hex kept for a human to trace. Money stays floating in this ticket on purpose - see ADR-056; this phase proves the database swap and nothing else.

**Blocked by:** 16 - Every gate reddens in CI on a planted failure.

- [ ] 146 models, 81 native enums, 225 foreign keys and 386 indexes translated mechanically, not by hand
- [ ] Every id is `cuid()`, with the old ObjectId hex kept in an indexed `legacy_id` column
- [ ] No application code looks anything up by `legacy_id`, and a check proves it
- [ ] Money columns are still floating-point; no money type changes in this ticket
- [ ] The migration is reversible and re-runnable, with a dry run

## Corrected 25 November 2026 (P7, Lane 3): 225 foreign keys, not 278

**Corrected 25 November 2026 (P7, Lane 3).** This document read *"278 relations as real foreign keys"*. **The number is 225.** Of the **277** `@relation` attributes in the schema -- the 278th occurrence of the word is prose at `schema.prisma:463`, not an attribute -- **52 are back-references and create no constraint**: a relation is one foreign key, written on one side and named on both. Measured, not reasoned: `docs/docs/findings/LANE-2-the-mechanical-schema-translation.md` section 1, taken at `darify-platform` `b77c40f8` (= `sukaan-api` `324c21cc`). The argument here is unchanged -- 225 real foreign keys and 386 real indexes are still guarantees the old build-time test was standing in for.
