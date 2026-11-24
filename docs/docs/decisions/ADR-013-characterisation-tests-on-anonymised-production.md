# ADR-013 — Phase 0 is gated by golden-master runs on an anonymised production snapshot

**Date:** 2026-11-06
**Status:** accepted

**Question.** Phase 0 must produce byte-identical output for invoice generation, payment allocation, the owner statement and the trial balance. The existing 59 tests run on an in-memory `fake-prisma`, which can't catch real-database failures such as missed includes, missing indexes, or backfills that skip legacy rows. What do the characterisation tests run against?

**Answer.** The merge gate is a golden-master comparison on a disposable real MongoDB (a replica set, as Prisma transactions require), restored from an anonymised production snapshot:
1. Dump the four critical outputs as JSON and PDF bytes.
2. Run the Phase 0 migration.
3. Dump again and diff.

It runs before the Phase 0 merge and again in the production cutover rehearsal. The same harness, seeded from `scripts/seed-demo-company.ts`, runs in CI on every commit. The disposable database is Docker or a throwaway Atlas cluster, not `mongodb-memory-server`, so no dependency is added. Handling production data needs a written anonymisation procedure, which must exist before the first snapshot is taken.

**Considered options.**
- Demo-seed-only was rejected as the gate, because the demo lacks legacy rows (old ledger types, null `rentPeriods`, retired statuses).
- Fake-prisma-only was rejected because it misses the riskiest class of bug.

**Amendment (2026-11-06, ADR-016, answering Q0.1).** "PDF bytes" in step 1 above means **the data each PDF is drawn from**, not the literal bytes of the file. PDFs are drawn in the browser and stamp their own creation time, so their bytes can never match. CI compares that JSON on every commit, and the rehearsal compares it once on the anonymised snapshot. Masked fields are governed by the mask register in ADR-016.

**Amendment (2026-11-07, ADR-049).** There is no production, so there is no production snapshot. The golden-master comparison stays exactly as written (ADR-049 U1) and its baseline is the demo-seed run. "Restored from an anonymised production snapshot" and the cutover rehearsal are **dormant** until the first time a run is made on a copy of real data (ADR-049 D7); the anonymisation procedure stays written for that day.
