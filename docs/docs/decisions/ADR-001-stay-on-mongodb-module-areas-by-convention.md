# ADR-001 — Stay on MongoDB; module areas are enforced by convention and a build-time test

**Date:** 2026-11-05
**Status:** accepted

**Question.** The build mandate's Phase 0 assumes a relational database: separate schemas per module, foreign keys, joins, partial unique indexes and reversible migrations. The existing system runs on MongoDB through Prisma (`Backend/prisma/schema.prisma`), and Prisma on Mongo has none of the relational guarantees. What does "split the database into module areas" mean here?

**Answer.** Stay on MongoDB. A module area is a set of collections that the module owns, with a naming prefix. The ban on cross-module references is enforced by an architecture test that parses the Prisma schema and the TypeScript imports, not by the database. Partial unique indexes ("one active role per unit per module") are created natively with `partialFilterExpression` by a raw index script. A reversible migration is an up/down script pair with `--dry-run`, in the existing `Backend/scripts/` style.

**Considered options.**
- Separate Mongo databases per module was rejected. Prisma allows one datasource per client, and transactions can't span databases, which would break atomic posting of documents with their journal entries.
- Moving to PostgreSQL was rejected. It rewrites every data access in a working production system, against Rule One.

**What changed because of it.** Guarantees the mandate expects from the database, foreign keys above all, are now guarantees from the build-time test. Wherever the mandate says "enforced in the database", read it as "enforced by a native Mongo index where one exists, otherwise by the architecture test, and never by application code alone".
