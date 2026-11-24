# 17 — Translate the schema to PostgreSQL

**What to build:** The same 146 models, in PostgreSQL, with the guarantees Mongo never gave: 81 enums as native enums, 278 relations as real foreign keys, 386 indexes as real indexes, and every ObjectId replaced by a generated id with the old hex kept for a human to trace. Money stays floating in this ticket on purpose - see ADR-056; this phase proves the database swap and nothing else.

**Blocked by:** 16 - Every gate reddens in CI on a planted failure.

**Status:** ready-for-agent

- [ ] 146 models, 81 native enums, 278 foreign keys and 386 indexes translated mechanically, not by hand
- [ ] Every id is `cuid()`, with the old ObjectId hex kept in an indexed `legacy_id` column
- [ ] No application code looks anything up by `legacy_id`, and a check proves it
- [ ] Money columns are still floating-point; no money type changes in this ticket
- [ ] The migration is reversible and re-runnable, with a dry run
