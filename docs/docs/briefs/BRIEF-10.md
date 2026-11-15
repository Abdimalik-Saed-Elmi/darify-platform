# Brief 10 — and its handover prompt

**Date:** 2026-11-07
**One file, brief and handover together.**

---

## Before the work: where the project actually stands

Everything built in the last four days is finished, proven and **parked**. Read the gates:

```
Tier 1 deployed  →  phase-0/boundaries cut  →  kernel split  →  steps 3–7 land
P2-1 books inversion  →  assoc code may merge
production baseline  →  steps 8 and 9 may start          (ADR-048, R7-G-1)
```

Not one of those first gates can open until the deploy works. Steps 8 and 9 are refused by
ADR-048. Association code cannot merge. The boundaries branch cannot be cut. The sales module
cannot meet real data until the ACL change is deployed.

**The critical path is now two nights of the owner's time on the droplet, and nothing an agent does
changes that.** Say it once in the final report, with the gate list, and then get on with the work
below. Do not repeat it; he knows.

Only one large piece of work is genuinely unblocked, and it happens to be the one that opens the
next gate. That is this run.

---

## Handover prompt — paste this

You are taking a long unattended run on the Sukaan Property Management platform. Read
`docs/briefs/BRIEF-10.md` in full, then `docs/questions/PHASE-0-answers-round-7.md`.

**Models.** Every agent on Opus or Fable, no other model anywhere. **Fable for every section agent,
count, measurement, refactor, test-writing and documentation pass; Opus only for the orchestrator,
the ledger reviewer and the architecture reviewer.** Brief 9 ran 100% Opus until 13:50 and lost
twenty minutes to the limit as a result. Report agent-hours per model at the end.

**Shape.** One orchestrator; parallel section agents; a ledger reviewer and an architecture
reviewer who review work they did not produce. The contract is written and **independently reviewed
before any section branches** — that rule caught 24 errors before anyone branched in Brief 9,
against five caught after ten agents had branched in Brief 8. Own branch and worktree per section;
no `git stash`; each agent keeps its scripts in its own folder; one integration pass at the end.

**Evidence rules, from Brief 9's three bad numbers.** "1,260 tests passing" excluded the
database-backed suites; the handover suite failed 14/14 so six "fixed" defects had no running test
behind them; H's suite failed 20 of 23 on the integrated tree. So: **a suite that cannot run is not
a passing suite, and any count that excludes a category must name what it excludes.** Every
integration pass runs all database suites live and reports them separately, as Brief 9's final pass
did (12/12, 114/114, 0 skipped). That is the standard now.

**Questions.** Two safe options and one is smaller → take the smaller, one line in
`docs/decisions/RUN-DECISIONS.md`, carry on. Escalate to `PHASE-0-questions-round-8.md` only for
money, the client's real data, anything irreversible, anything contradicting an ADR, or a difference
a user would notice.

**Prohibitions.** Nothing deployed, nothing merged to `main`, no `assoc` code to
`phase-0/boundaries` until P2-1 closes, no force-push, no branch deletions, no database but local
harness ones, every commit in the owner's name, no secrets in any file. Report a refused
destructive operation rather than working around it.

**No idle minutes.** Append to `docs/briefs/BRIEF-10-progress.md` as each piece closes, with the
clock time. Blocked → record a default and take the next item.

---

## A — P2-1, the books inversion. This is the run

12–21 engineer-days of work, and **the only gate on this list that an agent can open.** Until it
closes, no association code merges anywhere — so every line built in Brief 8 and Brief 9 for
Association Management sits on spike branches waiting for this one refactor.

The shape is known and counted: 107 allowlist entries, 143 call sites in 17 files, plus the 6
indirect write paths the ledger found that the first count missed. `books` reads source documents
directly; those reads invert so that the source modules hand `books` what it needs.

**Do it in slices, not in one movement.** Each slice: its own branch, golden master identical,
architecture test green, the database suites live, ledger review on every slice because all of this
is money. A slice that cannot be proven identical stops and is reported rather than argued.

**Three things to hold on to.** The allowlist shrinks as you go, and the shrink is the measure of
progress — report it per slice. P2-1's acceptance criteria 6 and 7 (catch-up, opening balances,
analysis views and re-post give the same outputs; each former write keeps the module record's
state) are the real test, not the balances. And if the true size turns out to be well outside
12–21 days once you are inside it, stop at a slice boundary and report the number — a bad estimate
found early is worth more than a finished refactor nobody budgeted for.

---

## B — the build consequences of round 7

Each argued in the answers file.

**R7-SA-8**, the subdivider: make the shared-owner rule **secondary to location and plot
identity**. It fires only when the two chains are not already distinguished — because the rule is a
proxy for "these might be the same land", and two chains 500 m apart with good coordinates are not.
Measure hold rates before and after on the reviewer's books, as N-1 was measured, and confirm P11
and P12 are still caught. If the number does not fall, report that rather than tuning it.

**R7-0a:** associations never read a Mandate's setting. One rule, two different charges, each with
its own configuration. The crossing disappears; close ADR-046's named gap.

**R7-SA-4:** allow a downward deposit correction the account cannot cover, with
`acknowledgeShortfall` on the DealEvent and a durable alarm row. The refusal stays the default
path.

**R7-SA-7:** forfeiture requires no open hold, not a full chain. No title moves at a forfeiture.

**R7-AS-6:** an append-only budget cancellation record, releasing the month rows, refused once a
LevyRun exists.

**R7-B1-1:** keep the refusal and **hide pre-handover Invoices from the tenant portal**. A tenant
who is shown an invoice and then refused at "Pay" generates a support call every time.

**R7-AS-1:** the excluded unit's shortfall appears **on the association's statement**, not only in
the run's record.

**R7-SW-2:** amend ADR-008 — the module is shown locked; the module's **data** is not reachable.
Write the distinction in rather than leaving an apparent contradiction.

**And one gate list.** Three items join the ACL blocker as named gate items for the sales and
association modules, each blocking that module from meeting real data: **R7-AC-1** (role-scope
title evidence), **R7-AS-4** (association money that is not a levy), **R7-SA-11** (the web form
sends `coordinateDecimals`). Write them into the phase plan's gate table the way AC's blocker was
written, with the reason stated.

Also: give the **21 hidden cross-area hops** (9 of them core reading pm) a named Phase 1 task with
the count and an owner. They are findings, not a held snapshot.

---

## C — rehearse the release without touching production

When the deploy finally works, the Tier 1 and Tier 2 release should be a **rehearsed procedure**,
not a first attempt made at night by one tired person. Everything except the real data can be
rehearsed now.

Build a local mongod seeded to production's **shape** — the collections, the index set, duplicate
receipt numbers before the cutoff, a membership in each state, a book with a start date — using
invented data only, since Q5 is unanswered and no production read is permitted. Then run the whole
sequence end to end against it: `indexes-up` with its cutoff and release window, the three surveys
(duplicates, counter floors, gateway overpayments), the Tier 2 stack, the bake probes, and the
rollback.

**Report the wall-clock time of each step and every place the runbook's wording did not match what
actually happened.** That second list is the valuable output. A runbook that has been executed once
against a stand-in is a different document from one that has only been reviewed, however carefully
— and this one has now been reviewed four times.

---

## D — the step 5 remainder, as overflow

58 files, 78–102 engineer-hours, listed in `STEP-5-remainder.md`. Buildable on spike branches; only
merging is gated. Take it if A, B and C close early, in the slices the remainder document already
defines, and stop at a slice boundary rather than part-way through one.

---

## What must exist at the end

P2-1's slices with their allowlist shrink per slice and the ledger's verdict on each. Round 7's
consequences built, with the hold-rate numbers for R7-SA-8. The rehearsal's timing and its list of
places the runbook did not match reality. `BRIEF-10-progress.md`, `RUN-DECISIONS.md`,
`PHASE-0-questions-round-8.md`, the regenerated status page, the agent-hours split per model,
everything pushed.

**The number I will look at first:** how much of P2-1 closed, against 12–21 engineer-days. That
figure is what decides when Association Management can merge, and it is currently the only gate on
the list that does not have the owner's name on it.

Brief 9's report named the places my brief was wrong and corrected two of them against accepted
ADRs before anyone branched. That is the most valuable habit in this arrangement. Keep it.
