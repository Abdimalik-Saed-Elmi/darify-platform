# ADR-051 — PostgreSQL and NestJS replace MongoDB and Express; ADR-001 is superseded

**Date:** 2026-11-24
**Status:** accepted
**Supersedes:** ADR-001 (stay on MongoDB). **Bears on:** ADR-045 (the four controls), ADR-010 (money), ADR-018 (frozen responses).
**Reviewed:** the Rukna Enterprise archive of 24 November 2026. Every count cited here is in `docs/findings/MIGRATION-BRIEF-measured-against-the-tip.md`.

**Question.** ADR-001 rejected PostgreSQL in these words: *"It rewrites every data access in a working production system, against Rule One."* ADR-049 then recorded that there is no production system and no data. Does the rejection still hold?

**Answer.** No. The stack moves: Express → NestJS 11, MongoDB → PostgreSQL 16, two folders → one Turborepo monorepo, hand-rolled validation → class-validator DTOs, a local gate → GitHub Actions on real Postgres. **The product does not move.** Every product ruling in the migration brief's §4 survives unchanged. A stack migration that loses a product decision has failed even if every test passes.

ADR-001 is void in both halves. Its premise — a working production system whose data access cannot be rewritten — was withdrawn by ADR-049. Its consequence — that guarantees the mandate expects from the database become guarantees from a build-time test — is no longer necessary: 225 relations become real foreign keys, 386 indexes become real indexes, and uniqueness among live rows becomes a partial unique index (ADR-055).

**Corrected 25 November 2026 (P7, Lane 3).** This document read *"278 relations as real foreign keys"*. **The number is 225.** Of the **277** `@relation` attributes in the schema -- the 278th occurrence of the word is prose at `schema.prisma:463`, not an attribute -- **52 are back-references and create no constraint**: a relation is one foreign key, written on one side and named on both. Measured, not reasoned: `docs/docs/findings/LANE-2-the-mechanical-schema-translation.md` section 1, taken at `darify-platform` `b77c40f8` (= `sukaan-api` `324c21cc`). The argument here is unchanged -- 225 real foreign keys and 386 real indexes are still guarantees the old build-time test was standing in for.

**Considered options.**
- Staying on MongoDB and hardening the architecture test further was rejected. Three of this month's defects — two hand-written lists that must agree with no link between them, a date in a field nothing constrained, a figure that reads as profit and is not — are a family a relational database removes by construction.
- A big-bang rewrite was rejected. The order is P0 → P8 with the oracle carried across before the database moves, so that every phase ends with a system that runs and the work can stop at any phase boundary without having broken anything.

**What changed because of it.** ADR-001 is superseded in full. Wherever a document says "enforced by the architecture test, because Mongo cannot", read ADR-055 and ADR-057 for what enforces it now.

**One open point this ADR does not decide.** **ADR-045's control 2** — the invariant checked inside the same transaction as the write — exists in that form because, on MongoDB, *"an index can't block a payment"*. On PostgreSQL part of it could become a CHECK constraint or a trigger. All four controls stand exactly as written until somebody puts that question to the owner with a measurement beside it. Nothing in this ADR relaxes any of them.
