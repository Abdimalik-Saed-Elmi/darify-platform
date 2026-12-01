# 57 — Every PostgreSQL enum is declared in code-unit order, and a gate keeps it so

**What to build:** PostgreSQL sorts an enum column by **declaration order**; MongoDB sorts the
same value by **binary string order**. Lane 47 caught the difference live: two providers come
back swapped on the provider list and the bulk-bill context (`UtilityType`), declared as two
`(order)` classes. The port fix — behaviour to preserve is Mongo's order — is to declare
**every value of every enum in `schema.postgres.prisma` in code-unit order**. That matches
Mongo's sort, needs no call-site edits, and is free while P3 databases are rebuilt from
scratch; the app imports its enums from the Mongo client, so nothing else moves.

**Measured (PR #28's review, worktree at `0889af50`):** 62 of 82 Postgres enums are declared
in non-alphabetical order, across 86 fields. At least 13 single-line `orderBy` sites sort on
enum-typed fields: `type`×10, `priority` (`DashboardController.ts:214`,
`ManagerController.ts:221`), `role` (`UnitAssignmentController.ts:50`). Multi-line sites were
not counted — the sweep here re-measures with the N+1 plant discipline.

**Blocked by:** None — can start immediately. (Re-declaring an enum's order on a live
database needs migration care; doing it now, while lanes rebuild from `0001_prisma_baseline`,
costs nothing. Do not defer past cutover.)

## Acceptance criteria

- [ ] Every enum in `schema.postgres.prisma` declares its values in code-unit (binary string)
      order; the baseline DDL regenerated to match
- [ ] A schema gate test asserts every enum is declared sorted, **and a plant that unsorts one
      enum turns it red** (asserted landed, then reverted); the gate's own runner runs it
- [ ] The `orderBy`-on-enum sweep re-measured: named searches, per-file counts, the ref, and a
      planted N+1 site found — single-line AND multi-line shapes
- [ ] Lane 47 re-run with its two `(order)` declared classes **deleted**, passing status-clean
      — the declarations become unnecessary, which is the proof
- [ ] MongoDB behaviour untouched (the Mongo client's enums are not re-declared)
