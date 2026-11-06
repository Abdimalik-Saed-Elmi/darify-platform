# ADR-001 — Stay on MongoDB; module areas are enforced by convention and a build-time test

**Date:** 2026-11-05
**Status:** accepted. Amended 2026-11-06 by ADR-045 (runtime money rules) and ADR-041 (the test's rules, revision 2).

**Question.** The build mandate's Phase 0 assumes a relational database: separate schemas per module, foreign keys, joins, partial unique indexes and reversible migrations. The existing system runs on MongoDB through Prisma (`Backend/prisma/schema.prisma`), and Prisma on Mongo has none of the relational guarantees. What does "split the database into module areas" mean here?

**Answer.** Stay on MongoDB. A module area is a set of collections that the module owns, with a naming prefix. The ban on cross-module references is enforced by an architecture test that parses the Prisma schema and the TypeScript imports, not by the database. Partial unique indexes ("one active role per unit per module") are created natively with `partialFilterExpression` by a raw index script. A reversible migration is an up/down script pair with `--dry-run`, in the existing `Backend/scripts/` style.

**Considered options.**
- Separate Mongo databases per module was rejected. Prisma allows one datasource per client, and transactions can't span databases, which would break atomic posting of documents with their journal entries.
- Moving to PostgreSQL was rejected. It rewrites every data access in a working production system, against Rule One.

**What changed because of it.** Guarantees the mandate expects from the database, foreign keys above all, are now guarantees from the build-time test. Wherever the mandate says "enforced in the database", read it as "enforced by a native Mongo index where one exists, otherwise by the architecture test, and never by application code alone".

**Amendment (2026-11-06, ADR-045).** The reading above holds for **structural** rules: which collection may reference which. It does not hold for **runtime money** rules, such as the ring-fenced association accounts (Plan:456-457, 1354-1356). Neither an index nor a build-time test can block a payment. For those rules, "enforced in the database" means four controls, built in Phase 2 before any association money is live:
1. **One writer.** A single posting service is the only code that writes to an association's accounts, and the architecture test forbids any other module importing its internals.
2. **The invariant inside the transaction.** Every posting checks, in the same transaction, that the movement is matched to an approved fee line, an approved reimbursement or a resolution, and rolls back if not.
3. **A post-write check that alarms.** An out-of-band job re-checks the invariant and alarms on any violation, sharing no code with control 2.
4. **The three-way reconciliation.** Per association, per period: bank balance = sum of fund balances = sum of owner balances and liabilities. A difference blocks the period close.
