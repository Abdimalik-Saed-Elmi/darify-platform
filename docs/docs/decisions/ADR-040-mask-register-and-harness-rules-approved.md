# ADR-040 — The mask register and the harness rules are approved

**Date:** 2026-11-06
**Status:** accepted (the ADR-016 review is done)
**Answers:** round 2 Q8 (H1 to H10), approved with one addition to H10.

**Answer.**
- **H1.** Mask register entries R1 to R4 are approved (4 of the 10 allowed; `docs/plans/PHASE-0-mask-register.md`). At the rehearsal, R2 ranks only the stamps the harness wrote. Real `createdAt` values from the snapshot are compared raw.
- **H2.** Invoice and receipt numbers stay compared, not masked. Any new `crypto.randomInt` caller gets its own seeded stream in a reviewed harness commit, never a mask.
- **H3.** The rehearsal's frozen instant is the snapshot's newest write plus one day. The ledger agent proposes the Owners and the period by pseudonym (the last closed month, the five most active Owners, and every Owner with a change of Owner in that month), and the human approves the list.
- **H4.** Every Phase 0 backfill runs inside the harness through `GM_BEFORE_EXERCISE`, both in CI and at the rehearsal.
- **H5.** The seed and scenario gaps are closed by harness revision 3. Middleware and manager scope are covered by step 11's tests for each route group. Concurrency is out of scope; it goes with M2 in Tier 2.
- **H6.** Soft-deleted fee settings mean no fee. Step 8's Mandate records the deleted fee as history with `fees_are_assumed=false` and charges nothing.
- **H7.** The kept part of a partial WaafiPay refund, today booked as the Company's Other Income, is pinned as it is. That is a misposting, recorded in known-bugs. The correct treatment (it stays against the Invoice and the Owner) is decided in Phase 1.
- **H8.** Document counts stay in the manifest.
- **H9.** The M1 probe is added now, as a known bug. Its output flips when Tier 2 fixes M1.
- **H10.** The seed is left alone. **Addition:** Waberi Heights storing `totalUnits: 12` against a real count of 42 is a **cached count that has drifted**, not a text mismatch. It goes into known-bugs as a stale-denormalisation instance. **Step 9 checks every cached count against its real count, both before and after the move.** If the caches already disagree, the golden master faithfully preserves the disagreement, which is correct and worth knowing before anyone reads the numbers.

**What changed because of it.** The step 9 entry in `PHASE-0-plan.md` gains the cached-count check.

**Amendment (2026-11-07, ADR-049).** H1, H2, H4–H10 are unchanged. H3's frozen instant and pseudonym-chosen Owners describe the rehearsal on a production snapshot, which is void (ADR-049 V11). H10's cached-count check runs now on the seed (U5); its report against real counts is dormant until real data is imported (D14).
