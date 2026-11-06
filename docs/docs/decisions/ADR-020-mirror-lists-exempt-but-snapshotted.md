# ADR-020 — The architecture test ignores existing mirror lists, and a snapshot stops new ones

**Date:** 2026-11-06
**Status:** accepted
**Answers:** Q0.5.

**Question.** Prisma requires every relation to be declared on both ends, so core models list their `pm` records ("its Leases") even though nothing is stored on them. A literal schema check would fail on day one.

**Answer.**
- The test ignores mirror lists and checks **stored link fields** in the schema.
- It also checks the code. Core code may not use a mirror list to load module records, and may not import module code.
- **The exemption is bounded.** The current set of core-side mirror lists is snapshotted into the test as a fixture. The build fails when a core model gains a mirror that isn't in the snapshot. Existing mirrors are tolerated, and adding a new one is a decision someone has to argue for. Removing a mirror from the snapshot is always allowed.

**Considered options.**
- Removing the declared relations from the `pm` side was rejected. Every query that loads a Unit or Building together with its Leases or Invoices would need rewriting, which is hundreds of places in the riskiest part of Phase 0.

**Why this matters.** On MongoDB, with areas kept by convention (ADR-001), there are no schemas or grants. The architecture test is the only enforcement there is, so an unbounded exemption would grow into a loophole.
