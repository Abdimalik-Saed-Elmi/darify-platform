# 17 — Translate the schema to PostgreSQL

**What to build:** The same 146 models, in PostgreSQL, with the guarantees Mongo never gave: 81 enums as native enums, 225 relations as real foreign keys, 386 indexes as real indexes, and every ObjectId replaced by a generated id with the old hex kept for a human to trace. Money stays floating in this ticket on purpose - see ADR-056; this phase proves the database swap and nothing else.

**Blocked by:** 16 - Every gate reddens in CI on a planted failure.

- [ ] 146 models, 81 native enums, 225 foreign keys and 386 indexes translated mechanically, not by hand
- [ ] Every id is `cuid()`, with the old ObjectId hex kept in an indexed `legacy_id` column
- [ ] No application code looks anything up by `legacy_id`, and a check proves it
- [ ] Money columns are still floating-point; no money type changes in this ticket
- [ ] The migration is reversible and re-runnable, with a dry run

**Corrected 25 November 2026 (P7): 225 foreign keys, not 278.** Of the 277 `@relation` attributes
(the 278th occurrence is prose, `schema.prisma:463`), 225 are the owning side and become real
foreign keys; 52 are the back-reference and create none. The DDL this ticket produces carries
**240** in total — 225 + 9 scope keys + 6 for the three join tables. Measured at
`darify-platform` **`b77c40f8`** (= `sukaan-api` **`324c21cc`**) by
`scripts/schema-translate/measure.py` and `check.py --json`; see ADR-055's correction note and
`docs/findings/LANE-2-the-mechanical-schema-translation.md` (in the `sukaan-docs` repository until the P3 `docs/` reconciliation lands; see ADR-052) §1. The acceptance line above reads
225 for the same reason.

