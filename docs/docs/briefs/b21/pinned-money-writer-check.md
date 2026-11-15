# Phase 3 — the pinned build check (your ruling I)

> *"A run-time gate is only called by code that remembers to call it; the pinned check is what
> catches the writer that forgets. That is why this is worth more than the gate I was asking for."*
> — your ruling I, 14 November 2026
>
> And the plan's own words: *"A planted ungated money writer must **fail the build** — not a lint
> warning, not a review note. When it lands, the honest sentence in the report is not 'we fixed
> eleven'; it is 'a twelfth cannot be added silently'."*

**It is landed, and the sentence is now true.** Three new files in the API, no change to any money
path, no change to any screen.

---

## What it does, in one paragraph

Every place in `src` that **creates** a money record is now written down in one list, with a
sentence saying what stands over it. A money write that is not on that list **fails the build**.
The key is `file::function::model`, so moving code does not churn the list, and a second writer
added inside an already-guarded file is a new key — which is exactly the hole a "does this file
mention a guard?" check would have left open.

| | Measured |
|---|---|
| Files the check reads | **643** (of 923 `.ts` files in `src`; tests, test support, the demo seed and the checker itself are excluded) |
| `create` calls it looks at | 492 create calls exist in `src`; **19** of them create one of the eight money models |
| Money models watched | 8 — invoice, financialPayment, rentSchedule, utilityCharge, ownerLedgerTransaction, unitFeeSettings, ownerInvoice, ownerInvoicePayment |
| Pinned sites | **19**, each with a basis |
| Cases in the test | **11**, all passing; the architecture suite is 174 tests, green |

## The list read as a whole — what it now says out loud

- **Six sites are guarded** by one of the six run-time guards, and the basis names which one.
- **Three are deliberately ungated** — the monthly run, the bulk run and its service lines — on
  your ruling J: the automatic makers bill a lease that is still running after its unit's role has
  ended, because the service was agreed when the lease began.
- **Six are downstream of a document that was judged when it was raised** (bulk payments, a gateway
  payment, a deposit settlement, generated schedule rows, a reservation conversion, a service-only
  invoice raised from charges that already exist).
- **Two are the owner service-charge run**, which reads the Property Management scope itself and
  bills only the units inside it.
- **Two write money against a unit with no Property Management check anywhere**, and are now named
  in the code rather than left to be discovered:
  - `recordUtilityCharge` — a service charge is raised against a unit's active lease with no role
    test of any kind. You have ruled on rent, fees and schedules; **you have not yet ruled on
    service charges.** It is reported, not quietly gated.
  - `createFeeSettingsUnderMandate` — no check, and **no route reaches it**: its only caller is the
    demo seed. It is listed because an unguarded writer with no caller is one route away from being
    a twelfth door, and because a guard nothing reaches is a guard that rots.

## The rules the check enforces, so the list cannot rot

1. A site not on the list → the build fails, naming the file, the line, the function and the model.
2. A listed site that writes no money any more → the build fails as **stale**, so the list cannot
   describe code that is gone.
3. A basis under twenty characters → fails. "existing" is not a basis, and neither is "it already
   worked".
4. A basis that names something guard-shaped which **does not exist in the code** → fails.
5. Every guard the list may name must still exist in `src` → if one is renamed or deleted, the
   check fails rather than going on citing a protection that has gone.

A new entry is therefore never added to make a build pass; it is added when somebody can write the
basis truthfully.

## The test that matters

One case plants a money writer in a brand-new file —

```ts
export async function chargeTheFlat(companyId: string, unitId: string) {
  return prisma.invoice.create({ data: { companyId, unitId, rentAmount: 300 } as never });
}
```

— and **requires the check to refuse it**, by file, line, function and model. A second case appends
an ungated writer to `PaymentController.ts`, a file that already contains a guarded one, and
requires that to be refused too. If either case ever stops failing, the check has stopped working
and the sentence at the top of this page stops being true.

## What it caught on its first honest run — my own error

Rule 4 failed the build immediately, on my own writing: I had named the fee-settings guard
`assertUnitFeeSettingsInPm`. **No such function exists.** The real name is
`assertFeeSettingsUnitInPm`. A reviewer reading my basis would have nodded at it; the build did not.
Corrected in both the guard list and the basis. That is the whole value of pinning rather than
describing, and it happened within a minute of the check first running.

## What it does **not** catch — so you are not told it is more than it is

- **Updates.** Only creation is counted. An update of an existing row is governed by the rule that
  created it, and counting status changes would drown the list.
- **A money write through raw Mongo** (`db.collection(...)`) or through a model name built at run
  time from a variable. The scanner reads source text; a dynamic name is invisible to it.
- **The books themselves.** `JournalEntry` and `JournalLine` are deliberately out: the books post
  *from* these documents and never decide whether a unit may be charged. Cash and bank accounts are
  out for the same reason — they are not per-unit.
- **Whether a guard is correct.** The check proves a guard is *named and exists*. Whether it judges
  the right days is what rulings G, J, K and C decided, and what their own tests hold.

## Files

| File | What it is |
|---|---|
| `src/architecture/money-writers.ts` | the scanner, the eight money models, the guard names, the failure rules |
| `src/architecture/known-money-writers.ts` | the 19 pinned sites and their bases — the document a person reads |
| `src/architecture/money-writers.test.ts` | the 11 cases, including the planted writer that must fail |
