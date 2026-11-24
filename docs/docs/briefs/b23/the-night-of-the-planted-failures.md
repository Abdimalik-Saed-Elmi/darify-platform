# The night of the planted failures — 16 November 2026, 18:45 onwards

His rulings are recorded word-for-word in `docs/questions/b23/RULINGS-2026-11-16-1845.md`.
This is what was done with them.

**Who built what.** Every line below was built and verified by me (Opus 5) unless it
names an agent. Three agents ran in parallel on work that touches no money path: the
gate audit, the association-controls measurement, and the month-close-and-terms pair
(all on Fable). Every claim of theirs that this brief repeats, I verified myself
first, and where a claim was wrong or incomplete the brief says so.

---

## 1. The three gates that could pass over anything, and the proofs that now stop them

The audit of all 27 gates found **11 with a planted failure, 1 partly, 15 with
none** — and **13 that could pass wrongly whatever the code looked like**. Every
planted failure we had was in `src/architecture/`. No gate script, no
characterisation guard, no golden-master compare and no web guard had one.

It named three to plant first. All three were mine, all three written that same day.

### (a) The golden master knew WHERE the differences were, not WHAT they were

`expected-differences.json` recorded **file names**, and the check asked "does this
file differ?". So both trial balances, the books health check and the WaafiPay
allocation could change in **any** way — a wrong balance, a missing line, a
different total — and the gate printed `as expected` and passed.

**It was live on every landing that day, including the four that landed the platform
work.**

Fixed: an entry now carries the candidate's own sha256, and a fourth thing fails — a
recorded file that *differs differently*. The judgement moved to a pure function so
a planted failure can reach it. Seven cases, five planted. Proved both ways: with
the hash comparison removed exactly one test goes red, and it is the right one.

The hashes were taken from the `b23-ruling5` run and **confirmed byte-identical to
`b22-item5`'s before being recorded**, so they are an expectation and not a moving
target.

**And the hole inside the fix, which is the best argument for his rule:** I wrote
that planted failure under `scripts/` and **it ran nowhere** — vitest's include was
`src/**/*.test.ts`. A proof that a gate can fail is worth nothing if the proof is
never executed. A glob that matched nothing is the same bug as a verdict grepped
from human output, one layer further out. The suite now includes `scripts/**`, where
the golden-master compare and the money backfills live.

### (b) An all-skipped run read as a pass

`numTotalTests` **counts skipped tests**, and the verdict never looked at how many
passed. So a run in which every test skipped — lose the Mongo URLs and 205 skip;
leave a `.skip` on a describe and a whole file does — had `total > 0` and
`failed == 0`, and the gate said PASS over nothing at all.

Fixed: `passed === 0` is a FAIL, the skipped count is always printed, and a caller
may declare `MIN_PASSED` so a silent collapse from 1,395 to 12 fails rather than
being a smaller green number nobody reads. The judgement moved out of a `node -e`
heredoc into a file, because a judgement in a heredoc cannot be reached by a test.
**10 cases in `prove-vitest-verdict.sh`, 8 of them planted.** Proved both ways.

### (c) The landing pushed `HEAD` and reported the SHA it had gated

`land.sh` captured the SHA, ran the gates for forty minutes, pushed `HEAD`, and
printed the captured SHA. **Tonight several agents work in that worktree.** A commit
arriving during the run would have been pushed ungated, under another commit's name.

Fixed: it pushes the gated SHA by name, re-reads HEAD and the dirty count *after* the
gates, and refuses if the tree moved — "the thing tested is not the thing that would
go out". The decision is a pure function with **8 planted cases** in
`prove-land.sh`.

### What is still missing a planted failure

The audit's own list is in `every-gate-planted-failure-audit.md`. Three of the 15 are
now done. The ones it says can **pass on nothing at all** and are not yet fixed:

- the **live Mongo suites** — lose the URLs and 205 tests skip (the `MIN_PASSED`
  mechanism now exists to close this; it needs wiring into that gate);
- **`company-core-lists`** — a missing snapshot is rewritten and passes;
- **`pm-routes-characterisation`** — passes with `SW_CHAR_OUT` set;
- **`run-gates.sh` and the phase wrappers** — always exit 0.

It also found that the money-writer regex misses a line-wrapped `.create(`, `upsert`,
`createManyAndReturn` and aliased delegates. **None of those exist in the code
today**, so nothing is currently unguarded through that hole — but it is a hole.

---

## 2. Property Management: the landmine is defused, and the third cut is above his line

**Built tonight.** The backfill creates the `pm` entitlement row every company has
always deserved in fact and never had in the store. A missing row reads as "none",
so the first PM route to ask the entitlement question would have taken Property
Management from every company and every manager at once.

It is a separate, narrow door in the one writer, because `setEntitlement` refuses
`pm` outright (ADR-027) and that refusal is correct and stays. It only ever
**creates**. The test that matters finds a **suspended** `pm` row and leaves it
alone: a company whose PM was ended on purpose is not quietly reinstated by a
backfill. 10 cases. Dry by default.

**It has not been run against data.** The gate's mongod was down and seeding it is
most of a gate cycle. It goes through the existing `GM_BEFORE_EXERCISE` hook on the
next gate run, and **he sees the counts before anything is written** — the same rule
he set for the plan-version backfill.

### The third cut, measured

| | |
|---|---|
| PM **write** routes | **126** |
| PM read routes | 82 |
| of all admin routes | 528 |
| plus `/branches`, unclassified | 16 write |

My first count, by grep, said 92 — a **37% undercount**, because a grep cannot see a
sub-router or a plural mount. It is now counted by walking the real router, and the
count is a test, so it says so if it moves.

**`/branches` I will not classify for him.** In this system a "branch" groups
buildings — the web's building picker literally queries `["branches"]` — so it may be
PM, or it may be company structure an association-only company still needs. Sixteen
writes is too many to guess at.

**The cost: about 22 hours, range 18–26.** Above his 16-hour line, so by his own rule
I stopped rather than build it. What it is made of:

- the middleware that passes GET and gates writes — 3h (the mechanism exists for
  assoc and sales);
- applying it at the ~17 mount points, and deciding each — 4h. **The gating itself is
  cheap**: it goes on mounts, not on 126 routes;
- **re-recording the route characterisation and reviewing 126 changed answers one by
  one — 7h.** This is the bulk of the number, and it is the part that must not be
  rubber-stamped: that test drives every admin route for a company with no
  entitlement rows, which is exactly the world the backfill changes;
- the planted failure — a planted ungated PM write route must fail the gate — plus
  the architecture pin — 3h;
- the demo walk-through and the seed — 2h;
- ledger review — 3h. `/financial` is 35 of the 126 writes.

If he wants it under 16, the honest cut is to accept the characterisation re-record
as a single reviewed diff rather than route by route, which saves about 4 hours and
is the one place I would not cut.

---

## 3. Deposits counted as income — the badge is off

Verified at the source before anything changed, because the finding came from an
agent that had read code and run nothing: `dashboard-financials.service.ts` returns
`rentCollectedMTD: round2(collectedTotal)` — **everything collected** — and publishes
`depositPortionCollected` beside it as one of its parts. The web then computed
`netIncome = totalIncome − periodSpend` and drove a green **"Profitable"** badge off
it.

So a security deposit — money the company must give back, a liability the books
already know — was counted as income, and Profit & Loss would have contradicted the
badge on the same screen.

The badge is gone. The card now says what the figure is made of: *"everything
collected, less expenses — not profit"*.

**One thing for him, which the glossary work turned up and I agree with:** he ruled
the system says **Net profit** everywhere. **This card must not be renamed yet.**
Calling it Net profit while it still carries a deposit would replace one wrong claim
with another. The rename goes with the arithmetic, not before it.

---

## 4. The button that could not work

"Delete permanently" on an invoice, refused every time by the API — 409
`INVOICE_DELETE_NOT_ALLOWED`, item M9: an invoice is never hard-deleted, it is
cancelled, which reverses its journal entry and leaves the record readable.

The web offered **three** doors to that refusal: two buttons on the detail screen and
a row action in the list, **each behind a dialog that asked a person to type the
invoice number** to confirm something that could never happen.

All three are gone. The refusal stays. Cancelling is untouched — it works, and since
this morning it asks why. `tsc` named every leftover reference as each door came out,
which is the second time in the night the type-checker did the finding.

---

## 5. Association and company money: the controls measured

| | hours |
|---|---|
| Control 2 — the invariant inside the posting transaction | **51** |
| Control 3 — the independent re-check that alarms | **28** |

All estimated, not counted. Control 3 needs the record first.

**The approval record has to be new**, and this is the heart of it: *an append-only
authority to pay one named payee, up to a ceiling, over stated dates, of kind fee
line / reimbursement / resolution, recorded by one person and confirmed by a
different one, naming the committee member who signed, and drawn down by every
outflow.* No existing shape fits. Without that record, control 2 has nothing to match
against — which is why it was never built.

**And one thing in that measurement I checked myself, because it contradicts the
specification.** §3.8.1 says control 1 — *"one writer, the posting service, enforced
by the architecture test"* — is **built**. What is actually enforced:

- `assoc-single-writer.test.ts` pins one writer for **`AssocUnit` and
  `ParticipationQuota`** — the role and quota tables. **Not money.**
- the money-writer register scans **eight models**: `invoice`, `financialPayment`,
  `rentSchedule`, `utilityCharge`, `ownerLedgerTransaction`, `unitFeeSettings`,
  `ownerInvoice`, `ownerInvoicePayment`. **Every one of them is Property
  Management's. No association money model is in it.**

So a new writer of association money — a levy payment, a fund movement, the
association's cash — would be caught by **nothing**. Of the four controls over other
people's money: **control 1 is not what the specification says it is, 2 and 3 are
unbuilt, and only 4, the reconciliation, stands** — and a reconciliation is
detective: it tells you afterwards.

That is a correction to the specification, not to the agent's measurement, and it is
his to rule on.

---

## 6. The month close, and the terms

**Month close: 47 hours** for the smallest honest version (36.5 API, 9 web, 1.5
guide), soft range 43–52; the smallest useful cut is 30, and the agent recommends 35
because that keeps the stored trial balance and its planted-failure check. The
specification already describes a close (§3.8.5, §3.9.4, P1-M5), so that is what was
measured rather than an invention.

It is a **second boundary on the existing Books Start Date lock** — one journal
writer, and `assertBooksOpenFor` at 31 sites. **About twelve posting paths lack that
front-door check**; the agent did not read each one, which is why the number is soft
and is reported as soft. The number excludes P1-M5's immutable owner statements
(10–15 days). The health check reads today only, so it cannot prove a past month-end
was clean.

**The 26 terms are in the glossary** exactly as he wrote them (29 → 54 terms), with
Net income superseded and his reason recorded. Against the guides: 6 were already
right, 14 changed in the text, 6 had no Somali at all before.

Two things for him from that work:

- **"Sadar" for a journal entry is still in nine lines** of the manager guide, left
  for him to rule rather than changed.
- the Admin guide's glossary page is now 115pt too long for the builder — a layout
  job, not a decision.

---

## 7. What has not changed

The charge path is committed at `76865e1` and **has not landed**. Its sixth ledger
verdict is outstanding and nothing goes to `phase-0/boundaries` until it arrives.
Minor units is next, then deposits out of income, each with a reviewer who did not
write it.

Built on top of it since, all green: the golden-master fix (`ba12ad2`), the PM
backfill and the route count (`6624cb8`). The web's badge and button are at
`659ae02`.

**2,587 passed, 175 skipped, 0 failed**, read from the JSON reporter against a
declared floor.

---

*Built by me (Opus 5): the three gate fixes and their proofs, the PM backfill, the
route count, the badge, the button, and every verification above. Measured by agents
on Fable: the gate audit, the association controls, the month close and the terms.*
