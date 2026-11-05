# ADR-010 — Money is stored as integer minor units; PM is converted in Phase 1; one currency per Company

**Date:** 2026-11-06
**Status:** accepted

**Question.** Every money amount today is a `Float` (149 fields, including `JournalLine.debit`/`credit`), with hand rounding in controllers. The ledger rules need sums exact to the cent: largest-remainder apportionment, instalment checksums, Funds that balance. Prisma's MongoDB connector has no `Decimal`. How is money represented?

**Answer.**
- All new money fields in `assoc`, `sales` and `books` are integer minor units (cents).
- Phase 0 leaves PM's Float fields untouched, because Phase 0 can't change behaviour.
- Phase 1 converts PM's money fields to integer minor units alongside its financial-document rework (credit notes, reversals, period lock), protected by characterisation tests.
- Until then, the `books` posting service rounds PM Floats to cents exactly once, at posting.
- Each Company has exactly one currency. Every amount in a Company, across all Modules and Books, is in that currency.

**Considered options.**
- Keeping Float and rounding to 2 dp at every step was rejected, because the exactness guarantees would rest on discipline instead of the type.
- Converting new modules only and leaving PM on Float permanently was rejected, because two representations would last indefinitely.

**What changed because of it.** No Phase 2 or 3 table is created with a Float money field.
