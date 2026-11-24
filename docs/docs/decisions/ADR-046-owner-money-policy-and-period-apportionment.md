# ADR-046 — Owner money policy for M6 and M10, and a period-apportionment setting on the Mandate

**Date:** 2026-11-06
**Status:** accepted. Fixed in Phase 1; Phase 0 reproduces both bugs (known-bugs rows 9 and 10).
**Answers:** round 2 Q11, with one structural change to M6-Q3.
**Amends:** plan step 8 (one Mandate field). **Defects:** `docs/findings/M6-M10-owner-money-defects.md`.

**Answer.**
- **M6-Q1.** Rent for a period before a change of Owner, collected after the change, goes to the Owner whose Ownership covers the rent period, at that Mandate's Service Fee. If a sale assigns arrears to the buyer, that is recorded explicitly on the new Mandate and never inferred.
- **M6-Q2.** A back-dated change of Owner is allowed only as a correction. It reverses and re-posts the Owner side of the open Invoices it covers. If covered rent has already been paid out, the correction is refused until an Owner-to-Owner transfer is recorded. Management Charges for the affected periods are re-issued under the same rule.
- **M6-Q3.** A split period goes wholly to the Owner holding the Unit on its first day, which matches today's Management Charge rule. **It is a setting, not a constant:** the Mandate carries **`periodApportionment`**, either `whole_period` (the default) or `pro_rata`, from step 8 onward. Phase 1 behaves as `whole_period`. Phase 2 associations apportion by days (`seller_share = levy × days_owned ÷ days_in_period`) by setting `pro_rata`, with no migration. A rentals client who wants pro-rata can have it too. That way the platform never holds two hard-coded answers to the same question in two modules.
- **M10-Q1.** A FIXED Service Fee is charged per rent period. It is accrued in proportion to the rent collected and computed cumulatively, so it lands exact to the cent once the period is fully paid.
- **M10-Q2.** Historical over-charges are refunded in Phase 1 as dated correction documents, counted by M10-E1. Old rows are never recomputed.

**Why the field is added now.** It costs nothing today, and it can't be retrofitted cheaply once Mandates exist in production. Step 8 backfills every Mandate as `whole_period`, which is what the system does today, so the golden master is unaffected.

**Amendment (Brief 9, 2026-11-07; round 6 R6-0b). One live source for the setting.**
- `periodApportionment` lives on the **Association** for levies (Brief 8 section B), with this ADR's enum and semantics.
- When step 8 builds the Management Mandate, the setting **moves to the Mandate**. The Association's copy then becomes a **fallback**, read only when no Mandate exists for the Unit and period.
- **Applying vs resolving.** There is one function that *applies* the rule: B's `src/areas/core/ownership-period.ts` (`ownersForPeriod`), which takes the setting as a parameter. Section C's separate copy is removed in Brief 9, so the rule has one implementation.
- **Where the setting is resolved.** Core cannot resolve the setting, because it may not read Association (assoc) or a Mandate (pm). Each Module resolves it from its own record and passes it in. The fallback "Association's copy only when no Mandate exists" crosses assoc → pm, so it can only be resolved at the composition root, or through a value pm exports. Which of those it is, is round 7 (R7-0a). No code may read both sources and choose between them in a Module.

**Amendment (Brief 11 section 8, 2026-11-09; round 7 R7-0a). The named gap is closed: there is no fallback.**

A Management Mandate is an agreement between an Owner and the manager, and it governs rent. An Association's levy is an agreement between the Association and its Owners. They are one rule applied to two different charges, each configured where it belongs. **Associations never read a Mandate's setting, and a Mandate never reads an Association's.** A Unit may sit under a `whole_period` Mandate inside a `pro_rata` Association without inconsistency.

Two sentences of the Brief 9 amendment above carried round 6's fallback. Both are superseded:
1. **"The setting moves to the Mandate, and the Association's copy becomes a fallback."** It does not move. The Association keeps its own `periodApportionment` for levies, and the Mandate carries its own for rent (step 8). Neither is a fallback for the other.
2. **"The fallback crosses assoc → pm and must be resolved at the composition root or through a pm export."** Round 7 removed the crossing, so nothing is resolved there and pm exports no value for it.

**What stands:**
- One function applies the rule: core's `ownersForPeriod`, which takes the setting as a parameter.
- Each Module resolves the setting from its own record. assoc reads it from the Association. pm reads it from the open Mandate (`rentPeriodOwners`).
- No code reads both sources.
- Step 8 backfills every Mandate as `whole_period`. Nothing in Phase 0 sets `pro_rata` on a Mandate.
