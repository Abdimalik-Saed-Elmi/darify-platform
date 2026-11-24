# The first-real-data gates

Things that are correct on seeded data and may not be correct the day a client's own
records are imported. They are not defects: nothing in the code is wrong. They are
questions the imported data has to be asked before anyone bills from it.

Opened 14 November 2026 at the owner's instruction: *"Add it to the first-real-data gate
list, not to the defect list, because that is where it will actually bite."*

Each gate says what to check, how to check it, and what to do when the answer is bad.

**Re-opened 15 November 2026**, on the owner's instruction in `PATH-TO-COMPLETE.md` section 10:
*"The first-real-data gates — P2-1, R7-AC-1, R7-AS-4, R7-SA-11 and fee-rate-without-role — go back
to being gates, checked against the first real import, not tasks to be ticked."* The five he names
are now all here, in one list, each written as a check with a bad answer and a remedy. **Nothing on
this page is a task. Nothing on it is ticked. Each is a question asked of the data the day it
arrives**, and G1 below is his fee-rate-without-role.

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

## G4. P2-1: the books health check on real data (ADR-049 D15)

**Why it is a gate and not a task.** P2-1's criterion 4 asks the books health check, run through
the new ports, to give the same result as before **on a dedicated snapshot**. There is no
production to take a snapshot from, so it runs today on the demo seed plus fixtures covering every
document type — which is the alternative the criterion itself names. The snapshot half is dormant
**until real data exists** (`docs/plans/PHASE-2-prerequisites.md`, criterion 4).

**What to check, on the first real import.** Run the books health check and the catch-up preview
over the imported company from its first activity, and compare with the same run before the ports
changed. The pending list must be non-empty for each of the sixteen document types.

**What a bad answer looks like.** Any document type with nothing pending on a company that plainly
has such documents: a type the catch-up cannot see moves no balance, and on a caught-up snapshot
that is invisible.

**What to do.** Stop before billing from the import, and name the type that is missing.

## G5. R7-AC-1: a witness's ID scan, on the first real title evidence

**The fault it would cause.** Title evidence can carry a third party's identity document. Until the
sales module's release gate is built, such a scan is visible to every role that can open the unit,
not only to the people doing conveyancing (`docs/plans/PHASE-0-plan.md`, gate row 10).

**What to check.** Before the first real title evidence is uploaded: who can open it, and whether
any of it is a person's identity document.

**What a bad answer looks like.** A real ID scan readable by a clerk with no conveyancing role.

**What to do.** Do not upload real identity documents until the gate's narrowing is built.

## G6. R7-AS-4: association money that is not a levy, on the first real association

**The fault it would cause.** Bank interest, a refund, a transfer in, an expense paid from the
fund — association money that is not a levy — cannot be recorded, so the three-way reconciliation
has no way to resolve such a movement and will report a mismatch that nobody can clear
(`PHASE-0-plan.md`, gate row 11).

**What to check.** On the first real association, whether any movement on its account is not a levy
payment or its cancellation. The reconciliation already names them: `FOREIGN_CASH`.

**What a bad answer looks like.** Any foreign movement at all — the reconciliation becomes an alarm
that is always on, which is the same as an alarm that is off.

**What to do.** Record the movement outside the system and reconcile by hand until the gate is
built, rather than teaching people to ignore the mismatch.

## G7. R7-SA-11: coordinates, on the first real title data

**The fault it would cause.** The web form must send `coordinateDecimals`, or an accurate reading
is silently rounded into a missed match when a double sale is checked (`PHASE-0-plan.md`, gate
row 12).

**What to check.** On the first real title with coordinates: that what the form sent is what was
stored, to the decimals given.

**What a bad answer looks like.** A stored coordinate shorter than the one typed. A double-sale
check then compares the wrong thing, and says "no match" to a real one.

**What to do.** Fix the form before the first real title, or record coordinates only where the
match is checked by hand.

## G8. Two live utility bills for one unit and one month, before the index can be made

> "Seed it. But be clear with yourself about what that proves: it proves the index works and the
> planted failure bites. **It tells us nothing about a real client's data.** So the count against real
> data is a first-real-data gate, not a task… The index cannot be created on a database that already
> has duplicates, and the first time we meet one it will be somebody's live system."
>
> — the owner, 17 November 2026, 05:30

**The fault it would cause.** `UtilityBill` had indexes on company, customer, parent, tenant, status
and bill number, and **nothing on unit and period** — so one tenant could be charged twice for one
month of one unit, and nothing in the system would notice. The partial unique index
`one_live_bill_per_unit_period` refuses that from now on, proved against a real mongod. It governs
**new writes only**: every duplicate already in a database stays, and `createIndexes` fails outright
rather than creating the index over them.

**What to check.** Before the index is created on any real database, run
`countLiveBillDuplicates(prisma)` (`src/areas/utility/bill-index.ts`). It returns one row per
unit-and-period with more than one live bill, worst first. **Expect it to be empty, and do not assume
it.** The count must come first: creating the index is the second step, and it will refuse if the count
is not zero.

**What a bad answer looks like.** Any row at all. Each one is a unit that was billed twice for one
period, which means a tenant was asked for the same month twice — and the second bill may already be
marked paid.

**What to do.** Do not force the index. For each row, decide with the owner which bill is the real one
and cancel the rest (cancelling sets `isVoided`, which takes a bill out of the constraint, so the
period is then free). Only then create the index. If the count is large, the index is the smaller
half of the problem and the duplicates are the work.

**Note on `isVoided`.** It exists only so the index can read liveness: MongoDB's
`partialFilterExpression` accepts no `$ne`, so "status is not CANCELLED" cannot be expressed. On a
database that predates the field, every row defaults to `false` — including cancelled bills, which
would then still block their period. **So the gate has a second step: set `isVoided: true` on every
existing row whose status is CANCELLED, before counting.** The mongo proof asserts the two never
drift, but it can only assert that about rows it made.

---

---

Add a gate here whenever a rule is built that only governs new writes. The test is simple:
**would an import walk straight past this?** If so, the rule is not finished, and the gate
is where the rest of it lives.
