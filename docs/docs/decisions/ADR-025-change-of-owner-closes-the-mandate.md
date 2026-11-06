# ADR-025 — A change of Owner closes the Mandate and opens a new one; backfilled fees are marked as assumed

**Date:** 2026-11-06
**Status:** accepted
**Answers:** Q0.10.

**Question.** When a Unit's Owner changes, what happens to the Mandate? And what fees do backfilled historical Mandates carry?

**Answer.**
- A change of Owner **ends the current Mandate and opens a new one**, copying the fees across. It is the only option consistent with dated roles, and the only one that keeps a payout traceable to the right Owner across a sale.
- The backfill creates one closed Mandate for each past ownership period, plus the open one.
- Past fee values were never recorded, so backfilled closed Mandates carry today's fees. **That goes in the data as `fees_are_assumed: true`** on every backfilled closed Mandate. Every other Mandate defaults to `false`. Any report, statement or audit that touches historical fees can then exclude or flag them. These are financial terms attached to past periods. A note in a migration log isn't visible to whoever reads the record later, and someone would use those fees to work out what an Owner was owed in 2024 and be confidently wrong.

**Considered options.**
- One Mandate that survives a sale was rejected. ADR-007 already rejected the same loss of history for fees.
- A note in the migration log was rejected, because nobody reading the record would see it.
