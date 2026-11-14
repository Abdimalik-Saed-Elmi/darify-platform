# The first-real-data gates

Things that are correct on seeded data and may not be correct the day a client's own
records are imported. They are not defects: nothing in the code is wrong. They are
questions the imported data has to be asked before anyone bills from it.

Opened 14 November 2026 at the owner's instruction: *"Add it to the first-real-data gate
list, not to the defect list, because that is where it will actually bite."*

Each gate says what to check, how to check it, and what to do when the answer is bad.

## G1. A flat carrying a fee rate but no Property Management role

**The fault it would cause.** The Service Fee on rent is taken through a flat's open
mandate. Every live flat gets an open mandate by design (ADR-023), so a flat can carry a
fee rate while the company has no Property Management role for it. From 14 November 2026
no screen will *create* such a state — the fee-settings write and the invoice and payment
doors all refuse it (`docs/briefs/b17/ruling-g-ledger-review.md`). **Shutting those doors
removes none of the rows that already exist.** An import writes rows without passing any
screen.

**What to check, before the first invoice run on imported data.** List every unit that has
a live `UnitFeeSettings` row and is not in Property Management on the day of the run. The
predicate is `unitIdsOutsidePm` (`src/areas/pm/pm-unit-scope.ts`); the rows are
`unitFeeSettings` where `isDeleted` is false.

**What a bad answer looks like.** Any such unit: rent paid on its invoices will take a
Service Fee for a service the company does not provide.

**What to do.** Either tick the flat into Property Management from the day the agreement
really began, or clear its fee rate. Clearing is possible: the guard refuses only a write
that creates or raises a charge, never one that lowers or clears it.

**Who can answer it:** only the owner, from the client's own records.

## G2. Invoice periods stored with a time on them

**The fault it would cause.** From 14 November 2026 an invoice's period dates are read as
calendar days, so the Property Management rule and the books agree about the first day.
Rows written before that, or imported, may carry a time or an offset, and the utility
periods inside an invoice are not normalised at all.

**What to check.** Any `invoice.periodStartDate` or `periodEndDate` that is not UTC
midnight, and the same for `utilityCharge.periodStart` and `periodEnd`.

**What to do.** Normalise on import, or on a one-off pass, before the first run.

## G3. Payments naming a unit that is not their invoice's

**The fault it would cause.** A payment may no longer name a flat that is not its own
invoice's. Rows written before that rule are not re-judged, and a change to such a
payment's split re-posts its rent against the unit it names.

**What to check.** Payments where `unitId` is set and differs from the invoice's `unitId`.

**What to do.** Decide per row which unit is the true one; correct it before the split is
ever edited.

---

Add a gate here whenever a rule is built that only governs new writes. The test is simple:
**would an import walk straight past this?** If so, the rule is not finished, and the gate
is where the rest of it lives.
