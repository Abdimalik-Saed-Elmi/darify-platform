# The review of the advance recovery — the one that found my justification was false

The fifth and last of the five paths. The reviewer ran the suite, the type-check and **ten probes of
its own**, and its first finding is the one I would least like to have missed.

## 1. The thing I said was not recorded had been recorded all along

Four places in this change said a recovery *"left NO durable trace"*, that it was *"the one of the
five with no evidence to read"*, and that a legacy row's *"day could not be known"*.

**All three sentences are false, and the counter-evidence is twenty-five lines above the call they
justify.** `PayrollController` creates a **Payslip** in the same transaction, before calling
`recoverSalaryAdvances`, and `model Payslip` carries:

- `createdAt DateTime @default(now())` — **the day**,
- `advanceDeduction Float` — **a figure**,
- `payrollLineId String @unique` — **the attribution**, keyed by the very id the new kind groups on.

I verified it in the schema and in the route before changing a line. My re-measurement had found that
the *amount* survived in `remainingBalance` and stopped there; the Payslip survives all three.

**What the three new fields actually add**, which is worth having and is not what I claimed:

- **the amount *actually* recovered.** `Payslip.advanceDeduction` is the **planned** deduction,
  computed when the line was drafted (`getLumpSumAdvanceDeduction`), and it differs from the recovery
  whenever an advance is raised or cancelled between drafting and processing.
- a record that does not have to be inferred by joining another table.

**And the legacy warning was telling the admin something untrue** — *"the day it happened is not
known"*. The day is obtainable. The real obstacle is **attribution**: which advances a given line
recovered cannot be told apart once an employee has more than one payslip carrying a deduction, and
posting the wrong advance against the wrong line is worse than posting neither. That is what the
warning says now, and the reason is in the schema comment too.

**What this says about the run.** This change's own file carries the instruction *"this list is the
place that goes stale, so it is checked when a kind is added"* — and the change justified itself,
in four files, with a fact that was not one.

## 2. A wrong number, and exactly the one ADR-010 predicts

The catch-up accumulated **rounded pairwise**; the live path rounds **once on the total**. For the
same event:

| | two advances of 10.005 |
|---|---|
| live | **SALARIES 20.01** |
| caught up | **SALARIES 20.02** |

Reachable: `advanceCreateSchema` is `z.coerce.number().positive()` with no two-decimal constraint, so
`POST /advances` with `amount: 10.005` is accepted and stored. Four advances of 0.005 give 0.02 live
against 0.03 caught up.

ADR-010's own words are *"the exactness guarantees would rest on discipline instead of the type"*, on
a new `Float` money field. One line to fix: accumulate raw, round where the candidate is emitted, so
both paths share the arithmetic.

*(And the reviewer noted a third figure for the same event: the payslip's `advanceDeduction` is not
rounded at all. The first two are pre-existing; only the third was new, and it is gone.)*

## 3. The warning that now lied, in the same output that disproves it

The warning for a recovered-then-cancelled advance still said *"the recovery has no Journal Entry
yet, so the Opening Balances will show the difference"* — a sentence written when the recovery had no
kind. The fifth path gives it one, and the candidate deliberately does not filter `isDeleted`, so the
entry **is** posted. Measured by the reviewer: the run output posts `ADVANCE_RECOVERY: 1` and warns
about the discrepancy in the same breath.

The same stale-warning fault as commit `80316cd`. It fires only when the recovery was not recorded
now.

## 4. Three frozen responses, and the precedent one line above

`FROZEN_RESPONSE_OMIT` is the ADR-018 shim: *"fields Phase 0 adds to EXISTING models, hidden from
every query result unless a query selects them by name"*. `salaryAdvance` was not in it — and
`SalaryAdvance` is returned **whole** by three handlers (`GET /advances`, `GET /advances/:id`, and
the `POST` that creates one).

The entry directly above the gap reads `financialPayment: { fromHoldingDeposit: true }`, added for
precisely this reason, with a comment saying *"Payments are returned whole by many handlers"*. **I had
the precedent in front of me and did not follow it.** Nothing enforces that list automatically, which
is why no suite caught it.

## 5. It should assert — and the reviewer was right to refuse the straight read-across

The live post is not `strict` and its result is discarded, exactly as the settlement's was. Proven
reachable **through the real route**: `planBooksStartDate` allows a start date one day ahead, and
processing a payroll line in that window gave `HTTP 200`, an advance zeroed and marked REPAID, **no
entry, and no warning** — with the catch-up unable to take it either, filtering on the same date.

So it asserts. **`assertBooksOpenFor`, and not `strict: true`** — the distinction matters:

- the assertion is a **no-op when there is no Books Start Date at all**, which is the case this whole
  path exists to protect: a company in its first week must still be able to run its payroll.
- `strict` would refuse payroll to exactly those companies, which is the opposite of the ruling.

And the reviewer declined to call it as severe as the settlement's, with a reason I checked: **no
figure is wrong.** The Opening Balances line for Salary Advances is a plug — *outstanding now less
what the books recorded since the start* — and it absorbs this. The damage is a missing document and
a silent skip, not a wrong trial balance; no owner ledger is credited, and the date is never
user-typed. That is a more careful reading than "it looks like path 4, so it is path 4".

## 6. And four of my own plants left the suite green

- **The pairwise rounding** had no case, because every amount in the file had two decimals.
- **The legacy CANCELLED shape** had no case — cancelling overwrites the status, so those rows are
  `CANCELLED` with a nil balance, and the first version of the count asked only for `REPAID`.
- **The stale warning going quiet** had no case, which is the whole of that fix. And the case I wrote
  for it **could not fail**: the warning needs a DEBIT cash movement, and the case never disbursed
  the advance, so the condition was unreachable whatever the code said. It disburses through the live
  path now.
- **And dating the entry by the instant the rows recorded is not provable in this harness.** The
  plant restores a second reading of the wall clock, and in a fast local run both readings fall in
  the same millisecond, so every case stays green. It is right on reasoning — the row is the evidence
  for the entry, and on a slow connection they can land on different days — and **the code says it is
  not proved.** A comment claiming a plant that does not redden is worse than no comment.

One more of mine, caught by the second path's own test within a minute of being written: the new
condition used `=== null`, and on a row where the field is simply **absent** that reads `undefined`.
A strict null comparison missed every legacy row. That is the argument for running the whole suite
rather than the file you just touched.

## What the reviewer verified and left alone

- `REPAID` is written in exactly one place — grepped across `src`, `scripts` and `prisma` — so the
  legacy count's premise is sound, merely incomplete.
- `remainingBalance` has exactly two writers (creation, and the recovery to 0), so the amount claim
  holds.
- `updateMany` → per-advance `update`: four differences, **none a defect** — and the one worth knowing
  is that N round trips now sit inside a 20-second transaction, so a timeout rolls back the whole
  payroll-line processing.
- Two payroll lines for one employee: **the database stops it, not the code.** Mongo raises a write
  conflict and the retry re-reads and recovers nothing. And `postingKey` *cannot* catch that case,
  because two lines are two sources — so if both writes ever committed there would be two entries for
  one asset movement. Unchanged by this diff, and worth writing down.
- Golden master, demo seed, mirror snapshot, characterisation fixtures: **no change needed**, each
  checked rather than assumed.
